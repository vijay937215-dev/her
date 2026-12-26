// ============================================================================
// SLYTHERIN'27 – BLIND CODE ROUND 2
// Admin Control Panel Controller
// ============================================================================

(function () {
  const supabase = window.initSupabaseClient();
  if (!supabase) {
    window.location.href = "./login.html";
    return;
  }

  let roundConfig = null;
  let participants = [];
  let submissions = [];
  let evaluationsBySubId = {};
  let evalConfig = { reference_code: "", test_cases: [] };
  let activeSubmissionId = null;
  let serverOffsetMs = 0;
  let timerInterval = null;

  const alertEl = document.getElementById("admin-alert");

  function showAlert(msg, type = "success") {
    alertEl.textContent = msg;
    alertEl.className = `alert-banner ${type}`;
    alertEl.classList.remove("hidden");
    setTimeout(() => alertEl.classList.add("hidden"), 5000);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  async function verifyAdmin() {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData?.session) {
      window.location.href = "./login.html";
      return false;
    }
    const { data: adminRow } = await supabase
      .from("admins")
      .select("user_id")
      .eq("user_id", sessionData.session.user.id)
      .maybeSingle();

    if (!adminRow) {
      await supabase.auth.signOut();
      window.location.href = "./login.html";
      return false;
    }
    return true;
  }

  async function syncServerClock() {
    const t0 = Date.now();
    const { data } = await supabase.rpc("get_server_time");
    if (data) {
      const t1 = Date.now();
      serverOffsetMs = new Date(data).getTime() - (t0 + t1) / 2;
    }
  }

  function getRemainingSeconds() {
    if (!roundConfig || roundConfig.status !== "running" || !roundConfig.started_at) {
      return roundConfig ? roundConfig.duration_seconds : 0;
    }
    const endMs =
      new Date(roundConfig.started_at).getTime() + roundConfig.duration_seconds * 1000;
    return Math.max(0, Math.floor((endMs - (Date.now() + serverOffsetMs)) / 1000));
  }

  function renderRoundHeader() {
    if (!roundConfig) return;
    const pill = document.getElementById("admin-round-pill");
    const statusText = document.getElementById("admin-round-status");
    const countdown = document.getElementById("admin-countdown");

    pill.className = `pill ${roundConfig.status}`;
    statusText.textContent = roundConfig.status.toUpperCase();
    document.getElementById("duration-minutes").value = Math.max(
      1,
      Math.round(roundConfig.duration_seconds / 60)
    );
    countdown.textContent = window.formatDuration(getRemainingSeconds());
  }

  function startTimerLoop() {
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(() => {
      if (!roundConfig) return;
      document.getElementById("admin-countdown").textContent = window.formatDuration(
        getRemainingSeconds()
      );
    }, 500);
  }

  function statusBadgeClass(status) {
    if (status === "Correct") return "badge-correct";
    if (status === "Incorrect") return "badge-incorrect";
    if (status === "Needs Review") return "badge-review";
    return "badge-pending";
  }

  function renderStats() {
    document.getElementById("stat-participants").textContent = participants.length;
    document.getElementById("stat-submissions").textContent = submissions.length;
    document.getElementById("stat-correct").textContent = submissions.filter(
      (s) => s.evaluation_status === "Correct"
    ).length;
    document.getElementById("stat-winners").textContent = submissions.filter(
      (s) => s.is_winner
    ).length;
  }

  function renderSubmissionsTable() {
    const tbody = document.getElementById("submissions-tbody");
    if (!submissions.length) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);">No submissions received yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = submissions
      .map((s) => {
        const ev = evaluationsBySubId[s.id];
        const errDisplay = ev
          ? `${s.error_count} (${ev.passed_cases}/${ev.total_cases} passed)`
          : s.error_count;
        const winnerBadge = s.is_winner
          ? `<span class="badge badge-winner">#${s.winner_rank || "W"}</span>`
          : "—";

        return `
          <tr>
            <td><strong>${escapeHtml(s.participant_id)}</strong></td>
            <td>${escapeHtml(s.participant_name)}</td>
            <td>${new Date(s.submitted_at).toLocaleString()}</td>
            <td>${window.formatDuration(s.completion_seconds)}</td>
            <td><span class="badge ${statusBadgeClass(s.evaluation_status)}">${escapeHtml(s.evaluation_status)}</span></td>
            <td>${escapeHtml(errDisplay)}</td>
            <td>${winnerBadge}</td>
            <td>
              <button class="btn-outline inspect-btn" data-id="${s.id}" style="padding:6px 12px;font-size:12px;">
                Inspect &amp; Evaluate
              </button>
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll(".inspect-btn").forEach((btn) => {
      btn.addEventListener("click", () => openInspectModal(btn.dataset.id));
    });
  }

  function renderParticipantsTable() {
    const tbody = document.getElementById("participants-tbody");
    const subByUuid = new Set(submissions.map((s) => s.participant_uuid));
    if (!participants.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">No participants registered yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = participants
      .map(
        (p) => `
        <tr>
          <td><strong>${escapeHtml(p.participant_id)}</strong></td>
          <td>${escapeHtml(p.participant_name)}</td>
          <td>${escapeHtml(p.team_name)}</td>
          <td>${escapeHtml(p.college_name)}</td>
          <td>${new Date(p.registered_at).toLocaleString()}</td>
          <td>${
            subByUuid.has(p.id)
              ? '<span class="badge badge-correct">Submitted</span>'
              : '<span class="badge badge-pending">Pending</span>'
          }</td>
        </tr>
      `
      )
      .join("");
  }

  function renderWinnersTable() {
    const tbody = document.getElementById("winners-tbody");
    const winners = submissions
      .filter((s) => s.is_winner)
      .sort((a, b) => (a.winner_rank || 99) - (b.winner_rank || 99));

    if (!winners.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">No winners selected yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = winners
      .map(
        (w) => `
        <tr>
          <td><span class="badge badge-winner">#${w.winner_rank || "-"}</span></td>
          <td><strong>${escapeHtml(w.participant_id)}</strong></td>
          <td>${escapeHtml(w.participant_name)}</td>
          <td>${window.formatDuration(w.completion_seconds)}</td>
          <td><span class="badge ${statusBadgeClass(w.evaluation_status)}">${escapeHtml(w.evaluation_status)}</span></td>
          <td>
            <button class="btn-outline remove-winner-btn" data-id="${w.id}" style="padding:5px 10px;font-size:12px;">
              Remove
            </button>
          </td>
        </tr>
      `
      )
      .join("");

    tbody.querySelectorAll(".remove-winner-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await supabase
          .from("submissions")
          .update({ is_winner: false, winner_rank: null })
          .eq("id", btn.dataset.id);
        await loadAllData();
      });
    });
  }

  function openInspectModal(submissionId) {
    activeSubmissionId = submissionId;
    const sub = submissions.find((s) => s.id === submissionId);
    if (!sub) return;

    document.getElementById("modal-title").textContent = `${sub.participant_name} (${sub.participant_id})`;
    document.getElementById("modal-subtitle").textContent =
      `Submitted: ${new Date(sub.submitted_at).toLocaleString()} • Completion: ${window.formatDuration(sub.completion_seconds)}`;
    document.getElementById("modal-participant-code").textContent = sub.source_code;
    document.getElementById("modal-reference-code").textContent =
      evalConfig.reference_code || "// No reference solution configured yet.";
    document.getElementById("winner-rank-select").value = sub.is_winner && sub.winner_rank ? String(sub.winner_rank) : "";

    renderEvaluationDetails(evaluationsBySubId[sub.id]);
    document.getElementById("inspect-modal").classList.add("open");
  }

  function renderEvaluationDetails(ev) {
    const container = document.getElementById("modal-eval-results");
    if (!ev) {
      container.innerHTML = `<p style="color:var(--text-muted);font-size:13px;">No automated sandbox evaluation run yet.</p>`;
      return;
    }

    const casesHtml = (ev.case_results || [])
      .map(
        (c) => `
        <div style="padding:10px 12px;border:1px solid var(--border-violet);border-radius:8px;margin-top:8px;background:rgba(7,6,15,0.8);">
          <div style="display:flex;justify-content:space-between;font-size:13px;">
            <strong>${escapeHtml(c.name)}</strong>
            <span class="badge ${c.passed ? "badge-correct" : "badge-incorrect"}">${escapeHtml(c.status)}</span>
          </div>
          ${c.error ? `<pre style="color:#fca5a5;font-size:12px;margin:6px 0 0;white-space:pre-wrap;">${escapeHtml(c.error)}</pre>` : ""}
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:6px;font-size:12px;">
            <div><span style="color:var(--text-muted);">Expected:</span><pre style="margin:2px 0 0;">${escapeHtml(c.expected)}</pre></div>
            <div><span style="color:var(--text-muted);">Actual:</span><pre style="margin:2px 0 0;">${escapeHtml(c.actual)}</pre></div>
          </div>
        </div>
      `
      )
      .join("");

    container.innerHTML = `
      <div class="alert-banner ${ev.verdict === "Correct" ? "success" : "error"}">
        Verdict: <strong>${escapeHtml(ev.verdict)}</strong> • Passed ${ev.passed_cases}/${ev.total_cases} • Errors: ${ev.error_count}
        ${ev.compile_error ? `<pre style="margin:6px 0 0;white-space:pre-wrap;">${escapeHtml(ev.compile_error)}</pre>` : ""}
      </div>
      ${casesHtml}
    `;
  }

  async function loadAllData() {
    const [cfgRes, partRes, subRes, evalRes, ecRes] = await Promise.all([
      supabase.from("round_config").select("*").eq("id", 1).single(),
      supabase.from("participants").select("*").order("registered_at", { ascending: false }),
      supabase.from("submissions").select("*").order("submitted_at", { ascending: false }),
      supabase.from("evaluations").select("*"),
      supabase.from("evaluation_config").select("*").eq("id", 1).single(),
    ]);

    if (cfgRes.data) {
      roundConfig = cfgRes.data;
      renderRoundHeader();
    }
    participants = partRes.data || [];
    submissions = subRes.data || [];
    evaluationsBySubId = {};
    (evalRes.data || []).forEach((e) => {
      evaluationsBySubId[e.submission_id] = e;
    });

    if (ecRes.data) {
      evalConfig = ecRes.data;
      document.getElementById("reference-c-code").value = evalConfig.reference_code || "";
      document.getElementById("test-cases-json").value = JSON.stringify(
        evalConfig.test_cases?.length
          ? evalConfig.test_cases
          : [{ name: "Sample Case 1", stdin: "5\n", expected_output: "15" }],
        null,
        2
      );
    }

    renderStats();
    renderSubmissionsTable();
    renderParticipantsTable();
    renderWinnersTable();
  }

  // Tab switching
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const target = btn.dataset.tab;
      ["submissions", "participants", "reference", "winners"].forEach((t) => {
        document.getElementById(`tab-${t}`).classList.toggle("hidden", t !== target);
      });
    });
  });

  // Round Controls
  document.getElementById("save-duration-btn").addEventListener("click", async () => {
    const mins = Number(document.getElementById("duration-minutes").value);
    if (!mins || mins < 1 || mins > 240) {
      showAlert("Duration must be between 1 and 240 minutes.", "error");
      return;
    }
    const { error } = await supabase
      .from("round_config")
      .update({ duration_seconds: mins * 60, updated_at: new Date().toISOString() })
      .eq("id", 1);
    if (error) showAlert(error.message, "error");
    else showAlert(`Round duration set to ${mins} minutes.`);
  });

  document.getElementById("start-round-btn").addEventListener("click", async () => {
    const mins = Number(document.getElementById("duration-minutes").value) || 30;
    const { error } = await supabase
      .from("round_config")
      .update({
        status: "running",
        duration_seconds: mins * 60,
        started_at: new Date().toISOString(),
        stopped_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1);
    if (error) showAlert(error.message, "error");
    else showAlert("Round 2 is now LIVE!");
  });

  document.getElementById("stop-round-btn").addEventListener("click", async () => {
    const { error } = await supabase
      .from("round_config")
      .update({
        status: "stopped",
        stopped_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1);
    if (error) showAlert(error.message, "error");
    else showAlert("Round 2 has been stopped.");
  });

  // Save Reference C Solution & Test Cases
  document.getElementById("save-eval-config-btn").addEventListener("click", async () => {
    try {
      const refCode = document.getElementById("reference-c-code").value;
      const parsedCases = JSON.parse(document.getElementById("test-cases-json").value);
      if (!Array.isArray(parsedCases)) throw new Error("Test cases must be a JSON array.");

      const { error } = await supabase
        .from("evaluation_config")
        .update({
          reference_code: refCode,
          test_cases: parsedCases,
          updated_at: new Date().toISOString(),
        })
        .eq("id", 1);

      if (error) throw error;
      evalConfig = { reference_code: refCode, test_cases: parsedCases };
      showAlert("Reference C solution and test cases saved securely.");
    } catch (err) {
      showAlert(err.message || "Invalid test cases JSON.", "error");
    }
  });

  // Modal Actions
  document.getElementById("close-inspect-modal").addEventListener("click", () => {
    document.getElementById("inspect-modal").classList.remove("open");
  });

  document.querySelectorAll(".mark-status-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!activeSubmissionId) return;
      const { error } = await supabase
        .from("submissions")
        .update({ evaluation_status: btn.dataset.status })
        .eq("id", activeSubmissionId);
      if (error) showAlert(error.message, "error");
      else {
        showAlert(`Marked as ${btn.dataset.status}.`);
        await loadAllData();
      }
    });
  });

  document.getElementById("save-winner-btn").addEventListener("click", async () => {
    if (!activeSubmissionId) return;
    const rankVal = document.getElementById("winner-rank-select").value;
    const isWinner = Boolean(rankVal);
    const { error } = await supabase
      .from("submissions")
      .update({
        is_winner: isWinner,
        winner_rank: isWinner ? Number(rankVal) : null,
      })
      .eq("id", activeSubmissionId);
    if (error) showAlert(error.message, "error");
    else {
      showAlert(isWinner ? `Winner Rank #${rankVal} saved.` : "Winner status cleared.");
      await loadAllData();
    }
  });

  document.getElementById("run-sandbox-eval-btn").addEventListener("click", async () => {
    if (!activeSubmissionId) return;
    const btn = document.getElementById("run-sandbox-eval-btn");
    btn.disabled = true;
    btn.textContent = "Evaluating in Sandbox...";

    try {
      const { data, error } = await supabase.functions.invoke("evaluate-submission", {
        body: { submission_id: activeSubmissionId },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      evaluationsBySubId[activeSubmissionId] = data.evaluation;
      renderEvaluationDetails(data.evaluation);
      await loadAllData();
      showAlert("Sandbox evaluation complete.");
    } catch (err) {
      showAlert(
        err.message || "Sandbox evaluation failed. Ensure the evaluate-submission Edge Function is deployed.",
        "error"
      );
    } finally {
      btn.disabled = false;
      btn.textContent = "⚡ Run Sandbox Evaluation";
    }
  });

  // Export CSV
  document.getElementById("export-csv-btn").addEventListener("click", () => {
    const partByUuid = {};
    participants.forEach((p) => (partByUuid[p.id] = p));

    const headers = [
      "Participant ID",
      "Participant Name",
      "Team Name",
      "College Name",
      "Submitted At",
      "Completion Seconds",
      "Evaluation Status",
      "Error Count",
      "Is Winner",
      "Winner Rank",
      "Source Code",
    ];

    const csvEscape = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = submissions.map((s) => {
      const p = partByUuid[s.participant_uuid] || {};
      return [
        s.participant_id,
        s.participant_name,
        p.team_name || "",
        p.college_name || "",
        s.submitted_at,
        s.completion_seconds,
        s.evaluation_status,
        s.error_count,
        s.is_winner ? "YES" : "NO",
        s.winner_rank || "",
        s.source_code,
      ]
        .map(csvEscape)
        .join(",");
    });

    const csvContent = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `slytherin27_round2_submissions_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Logout
  document.getElementById("admin-logout-btn").addEventListener("click", async () => {
    await supabase.auth.signOut();
    window.location.href = "./login.html";
  });

  // Bootstrap & Realtime Live Updates
  async function bootstrap() {
    const ok = await verifyAdmin();
    if (!ok) return;

    await syncServerClock();
    await loadAllData();
    startTimerLoop();

    supabase
      .channel("admin-live-feed")
      .on("postgres_changes", { event: "*", schema: "public", table: "round_config" }, async () => {
        await syncServerClock();
        await loadAllData();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "participants" }, loadAllData)
      .on("postgres_changes", { event: "*", schema: "public", table: "submissions" }, loadAllData)
      .on("postgres_changes", { event: "*", schema: "public", table: "evaluations" }, loadAllData)
      .subscribe();
  }

  bootstrap();
})();
