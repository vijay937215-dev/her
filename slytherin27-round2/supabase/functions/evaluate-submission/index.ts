// ============================================================================
// SLYTHERIN'27 - BLIND CODE ROUND 2
// Supabase Edge Function: evaluate-submission
// Secure server-side C code evaluation via isolated sandbox API (Judge0 / Piston)
// Never executes untrusted code directly on the web server.
// ============================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface TestCase {
  name?: string;
  stdin: string;
  expected_output?: string;
}

interface SandboxResult {
  compiled: boolean;
  compileError: string;
  runtimeError: string;
  stdout: string;
  statusDescription: string;
  timeSec: string | null;
}

function normalizeOutput(text: string): string {
  return (text || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}

/**
 * Executes C source code inside an external isolated sandbox container.
 * Supports Judge0 CE (default) or Piston API via environment configuration.
 */
async function runInSandbox(sourceCode: string, stdin: string): Promise<SandboxResult> {
  const provider = (Deno.env.get("SANDBOX_PROVIDER") || "judge0").toLowerCase();

  if (provider === "piston") {
    const pistonUrl = Deno.env.get("PISTON_API_URL") || "https://emkc.org/api/v2/piston/execute";
    const resp = await fetch(pistonUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        language: "c",
        version: "10.2.0",
        files: [{ name: "main.c", content: sourceCode }],
        stdin: stdin || "",
        compile_timeout: 10000,
        run_timeout: 3000,
      }),
    });

    if (!resp.ok) {
      throw new Error(`Sandbox API error (${resp.status}): ${await resp.text()}`);
    }

    const data = await resp.json();
    const compile = data.compile || {};
    const run = data.run || {};

    if (compile.code !== undefined && compile.code !== 0) {
      return {
        compiled: false,
        compileError: compile.stderr || compile.output || "Compilation failed",
        runtimeError: "",
        stdout: "",
        statusDescription: "Compilation Error",
        timeSec: null,
      };
    }

    const runtimeErr =
      run.code !== 0 || run.signal
        ? run.stderr || `Exited with code ${run.code}${run.signal ? ` (${run.signal})` : ""}`
        : "";

    return {
      compiled: true,
      compileError: "",
      runtimeError: runtimeErr,
      stdout: run.stdout || "",
      statusDescription: runtimeErr ? "Runtime Error" : "Accepted",
      timeSec: null,
    };
  }

  // Default: Judge0 CE compatible API (self-hosted or RapidAPI)
  const judge0Url = (Deno.env.get("JUDGE0_API_URL") || "https://ce.judge0.com").replace(/\/$/, "");
  const judge0Key = Deno.env.get("JUDGE0_API_KEY") || "";
  const judge0Host = Deno.env.get("JUDGE0_API_HOST") || "";
  const cLanguageId = Number(Deno.env.get("JUDGE0_C_LANG_ID") || "50"); // 50 = C (GCC 9.2.0)

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (judge0Key) headers["X-RapidAPI-Key"] = judge0Key;
  if (judge0Host) headers["X-RapidAPI-Host"] = judge0Host;

  const resp = await fetch(`${judge0Url}/submissions?base64_encoded=false&wait=true`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      language_id: cLanguageId,
      source_code: sourceCode,
      stdin: stdin || "",
      cpu_time_limit: 2,
      memory_limit: 128000,
    }),
  });

  if (!resp.ok) {
    throw new Error(`Judge0 Sandbox error (${resp.status}): ${await resp.text()}`);
  }

  const res = await resp.json();
  const statusId = res.status?.id ?? 0;
  const statusDesc = res.status?.description || "Unknown";

  // Status 6 = Compilation Error
  if (statusId === 6) {
    return {
      compiled: false,
      compileError: res.compile_output || "Compilation Error",
      runtimeError: "",
      stdout: "",
      statusDescription: statusDesc,
      timeSec: res.time || null,
    };
  }

  // Status 3 = Accepted; 4 = Wrong Answer; 5 = Time Limit Exceeded; 7..12 = Runtime Errors
  const isRuntimeError = statusId >= 5 && statusId !== 6;
  const runtimeMsg = isRuntimeError
    ? [statusDesc, res.stderr, res.message].filter(Boolean).join(" — ")
    : res.stderr || "";

  return {
    compiled: true,
    compileError: "",
    runtimeError: runtimeMsg,
    stdout: res.stdout || "",
    statusDescription: statusDesc,
    timeSec: res.time || null,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing authorization header" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Verify caller identity and admin status using caller's JWT
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: adminRow } = await adminClient
      .from("admins")
      .select("user_id")
      .eq("user_id", userData.user.id)
      .maybeSingle();

    if (!adminRow) {
      return new Response(JSON.stringify({ error: "Forbidden: Admin privileges required" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const submissionId = body?.submission_id;
    if (!submissionId) {
      return new Response(JSON.stringify({ error: "submission_id is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Fetch submission and admin evaluation config using service role
    const { data: submission, error: subErr } = await adminClient
      .from("submissions")
      .select("*")
      .eq("id", submissionId)
      .single();

    if (subErr || !submission) {
      return new Response(JSON.stringify({ error: "Submission not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: evalConfig, error: cfgErr } = await adminClient
      .from("evaluation_config")
      .select("*")
      .eq("id", 1)
      .single();

    if (cfgErr || !evalConfig) {
      return new Response(JSON.stringify({ error: "Evaluation configuration not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const testCases: TestCase[] = Array.isArray(evalConfig.test_cases) && evalConfig.test_cases.length > 0
      ? evalConfig.test_cases
      : [{ name: "Default Run", stdin: "", expected_output: "" }];

    const caseResults = [];
    let compiled = true;
    let compileError = "";
    let runtimeErrorSummary = "";
    let passedCases = 0;
    let errorCount = 0;

    for (let i = 0; i < testCases.length; i++) {
      const tc = testCases[i];
      let expected = tc.expected_output ?? "";

      // If expected_output is empty and reference_code is provided, compute expected output from reference_code
      if (!expected && evalConfig.reference_code?.trim()) {
        const refRun = await runInSandbox(evalConfig.reference_code, tc.stdin || "");
        if (refRun.compiled && !refRun.runtimeError) {
          expected = refRun.stdout;
        }
      }

      const partRun = await runInSandbox(submission.source_code, tc.stdin || "");

      if (!partRun.compiled) {
        compiled = false;
        compileError = partRun.compileError;
        errorCount += 1;
        caseResults.push({
          case_index: i + 1,
          name: tc.name || `Test Case ${i + 1}`,
          passed: false,
          status: "Compilation Error",
          expected: normalizeOutput(expected),
          actual: "",
          error: partRun.compileError,
        });
        break;
      }

      const hasRuntimeErr = Boolean(partRun.runtimeError);
      if (hasRuntimeErr && !runtimeErrorSummary) {
        runtimeErrorSummary = partRun.runtimeError;
      }

      const normExpected = normalizeOutput(expected);
      const normActual = normalizeOutput(partRun.stdout);
      const passed = !hasRuntimeErr && normExpected === normActual;

      if (passed) {
        passedCases += 1;
      } else {
        errorCount += 1;
      }

      caseResults.push({
        case_index: i + 1,
        name: tc.name || `Test Case ${i + 1}`,
        passed,
        status: hasRuntimeErr ? partRun.statusDescription : passed ? "Passed" : "Wrong Answer",
        expected: normExpected,
        actual: normActual,
        error: partRun.runtimeError || "",
        time: partRun.timeSec,
      });
    }

    const totalCases = testCases.length;
    const verdict = !compiled
      ? "Incorrect"
      : passedCases === totalCases
        ? "Correct"
        : "Incorrect";

    const { data: savedEval, error: saveErr } = await adminClient
      .from("evaluations")
      .upsert(
        {
          submission_id: submission.id,
          compiled,
          compile_error: compileError,
          runtime_error: runtimeErrorSummary,
          passed_cases: passedCases,
          total_cases: totalCases,
          error_count: errorCount,
          verdict,
          case_results: caseResults,
          evaluated_at: new Date().toISOString(),
        },
        { onConflict: "submission_id" },
      )
      .select()
      .single();

    if (saveErr) throw saveErr;

    await adminClient
      .from("submissions")
      .update({
        evaluation_status: verdict,
        error_count: errorCount,
      })
      .eq("id", submission.id);

    return new Response(JSON.stringify({ evaluation: savedEval }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Evaluation failed" }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
