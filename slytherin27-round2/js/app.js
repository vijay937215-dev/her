// ============================================================================
// SLYTHERIN'27 – CODE SWAP ROUND 2
// Unified Single-Website Controller (Landing + Participant + Admin)
// ============================================================================

(function () {
  const DEFAULT_ADMIN_EMAIL = "admin@slytherin27.jec";
  const DEFAULT_C_TEMPLATE = `#include <stdio.h>

int main(void) {
    // Write your C program here.
    // The question and expected output are distributed on paper.
    
    return 0;
}
`;

  const supabase = window.initSupabaseClient();

  // Shared state
  let activeRoute = "home"; // "home" | "participant" | "admin"
  let roundConfig = null;
  let serverOffsetMs = 0;
  let timerInterval = null;

  // Participant state
  let currentParticipant = null;
  let currentSubmission = null;
  let monacoEditor = null;
  let editorInitialized = false;

  // Admin state
  let isAdminAuthenticated = false;
  let adminRealtimeBound = false;
  let participants = [];
  let submissions = [];
  let evaluationsBySubId = {};
  let evalConfig = { reference_code: "", test_cases: [] };
  let activeSubmissionId = null;

  // Views
  const views = {
    home: document.getElementById("home-view"),
    participantLogin: document.getElementById("participant-login-view"),
    waiting: document.getElementById("waiting-view"),
    workspace: document.getElementById("workspace-view"),
    submitted: document.getElementById("submitted-view"),
    expired: document.getElementById("expired-view"),
    adminLogin: document.getElementById("admin-login-view"),
    adminDashboard: document.getElementById("admin-dashboard-view"),
  };

  // Shared Header Elements
  const navHomeBtn = document.getElementById("nav-home-btn");
  const statusPill = document.getElementById("round-status-pill");
  const statusText = document.getElementById("round-status-text");
  const heroTermStatus = document.getElementById("hero-terminal-status");
  const timerEl = document.getElementById("countdown-timer");

  // Alerts
  const landingAlert = document.getElementById("landing-alert");
  const workspaceAlert = document.getElementById("workspace-alert");
  const adminLoginAlert = document.getElementById("admin-login-alert");
  const adminAlert = document.getElementById("admin-alert");

  const editorLockBadge = document.getElementById("editor-lock-badge");
  const submitBtn = document.getElementById("submit-code-btn");

  function showOnlyView(viewKey) {
    Object.entries(views).forEach(([k, el]) => {
      if (el) el.classList.toggle("hidden", k !== viewKey);
    });
    if (navHomeBtn) {
      navHomeBtn.classList.toggle("hidden", viewKey === "home");
    }
  }

  function showAlert(el, message, type = "error", autoHideMs = 0) {
    if (!el) return;
    el.textContent = message;
    el.className = `alert-banner ${type}`;
    el.classList.remove("hidden");
    if (autoHideMs > 0) {
      setTimeout(() => el.classList.add("hidden"), autoHideMs);
    }
  }

  function hideAlert(el) {
    if (el) el.classList.add("hidden");
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  // --------------------------------------------------------------------------
  // Setup Modal (Supabase URL & Anon Key)
  // --------------------------------------------------------------------------
  const setupModal = document.getElementById("setup-modal");
  document.getElementById("open-setup-btn").addEventListener("click", () => {
    document.getElementById("cfg-url").value = window.SLYTHERIN_CONFIG.getSupabaseUrl();
    document.getElementById("cfg-anon").value = window.SLYTHERIN_CONFIG.getSupabaseAnonKey();
    setupModal.classList.add("open");
  });
  document.getElementById("close-setup-btn").addEventListener("click", () => {
    setupModal.classList.remove("open");
  });
  document.getElementById("save-setup-btn").addEventListener("click", () => {
    window.SLYTHERIN_CONFIG.saveConfig(
      document.getElementById("cfg-url").value,
      document.getElementById("cfg-anon").value
    );
    window.location.reload();
  });

  // --------------------------------------------------------------------------
  // Server Clock & Countdown
  // --------------------------------------------------------------------------
  async function syncServerClock() {
    if (!supabase) return;
    const t0 = Date.now();
    const { data, error } = await supabase.rpc("get_server_time");
    if (!error && data) {
      const t1 = Date.now();
      const serverMs = new Date(data).getTime();
      serverOffsetMs = serverMs - (t0 + t1) / 2;
    }
  }

  function getServerNowMs() {
    return Date.now() + serverOffsetMs;
  }

  function getRemainingSeconds() {
    if (!roundConfig || roundConfig.status !== "running" || !roundConfig.started_at) {
      return roundConfig ? roundConfig.duration_seconds : 0;
    }
    const startMs = new Date(roundConfig.started_at).getTime();
    const endMs = startMs + roundConfig.duration_seconds * 1000;
    return Math.max(0, Math.floor((endMs - getServerNowMs()) / 1000));
  }

  function updateGlobalRoundHeader() {
    if (!roundConfig) return;
    const status = roundConfig.status;
    statusPill.className = `pill ${status}`;
    statusText.textContent =
      status === "running"
        ? "ROUND LIVE"
        : status === "stopped"
          ? "ROUND STOPPED"
          : "WAITING TO START";

    if (heroTermStatus) {
      heroTermStatus.textContent =
        status === "running"
          ? "ROUND 2 IS LIVE — ENTER ARENA NOW"
          : status === "stopped"
            ? "ROUND 2 HAS ENDED"
            : "Awaiting Admin to start Round 2...";
    }

    const rem = getRemainingSeconds();
    timerEl.textContent = window.formatDuration(rem);
    timerEl.classList.toggle("urgent", status === "running" && rem <= 120 && rem > 0);
  }

  function startTimerLoop() {
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(() => {
      if (!roundConfig) return;
      const rem = getRemainingSeconds();
      timerEl.textContent = window.formatDuration(rem);
      timerEl.classList.toggle(
        "urgent",
        roundConfig.status === "running" && rem <= 120 && rem > 0
      );

      if (
        activeRoute === "participant" &&
        currentParticipant &&
        !currentSubmission &&
        roundConfig.status === "running" &&
        rem <= 0
      ) {
        applyEditorLockState();
        showOnlyView("expired");
      }
    }, 500);
  }

  // --------------------------------------------------------------------------
  // SPA Navigation Router
  // --------------------------------------------------------------------------
  function navigateTo(route) {
    activeRoute = route;
    const targetHash = `#${route}`;
    if (window.location.hash !== targetHash) {
      history.replaceState(null, "", targetHash);
    }

    if (route === "home") {
      showOnlyView("home");
      return;
    }

    if (route === "participant") {
      renderParticipantRoute();
      return;
    }

    if (route === "admin") {
      renderAdminRoute();
    }
  }

  document.getElementById("go-participant-btn").addEventListener("click", () => navigateTo("participant"));
  document.getElementById("go-admin-btn").addEventListener("click", () => navigateTo("admin"));
  document.getElementById("brand-home-link").addEventListener("click", () => navigateTo("home"));
  navHomeBtn.addEventListener("click", () => navigateTo("home"));
  document.querySelectorAll(".back-home-btn").forEach((btn) => {
    btn.addEventListener("click", () => navigateTo("home"));
  });

  window.addEventListener("hashchange", () => {
    const h = window.location.hash.replace("#", "").toLowerCase();
    if (h === "participant" || h === "admin" || h === "home") {
      navigateTo(h);
    }
  });

  // --------------------------------------------------------------------------
  // PARTICIPANT PORTAL
  // --------------------------------------------------------------------------
  function initMonacoEditor() {
    if (editorInitialized) return;
    editorInitialized = true;

    require.config({
      paths: { vs: "https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.52.2/min/vs" },
    });

    require(["vs/editor/editor.main"], () => {
      monaco.editor.defineTheme("slytherin-green", {
        base: "vs-dark",
        inherit: true,
        rules: [
          { token: "comment", foreground: "4b7f5e", fontStyle: "italic" },
          { token: "keyword", foreground: "00ff66", fontStyle: "bold" },
          { token: "string", foreground: "86efac" },
          { token: "number", foreground: "34d399" },
          { token: "type", foreground: "10b981" },
        ],
        colors: {
          "editor.background": "#020904",
          "editor.foreground": "#f8fafc",
          "editorLineNumber.foreground": "#2e5c3e",
          "editorLineNumber.activeForeground": "#00ff66",
          "editor.selectionBackground": "#064e3b88",
          "editor.lineHighlightBackground": "#061c0e",
          "editorCursor.foreground": "#00ff66",
        },
      });

      const draftKey = currentParticipant
        ? `slytherin27_draft_${currentParticipant.participant_id}`
        : "slytherin27_draft";
      const savedCode = localStorage.getItem(draftKey) || DEFAULT_C_TEMPLATE;

      monacoEditor = monaco.editor.create(document.getElementById("monaco-editor-container"), {
        value: savedCode,
        language: "c",
        theme: "slytherin-green",
        fontSize: 15,
        fontFamily: "'JetBrains Mono', Consolas, monospace",
        lineNumbers: "on",
        tabSize: 4,
        insertSpaces: true,
        autoIndent: "full",
        formatOnPaste: true,
        formatOnType: true,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        automaticLayout: true,
        readOnly: false,
      });

      monacoEditor.onDidChangeModelContent(() => {
        if (currentParticipant) {
          localStorage.setItem(
            `slytherin27_draft_${currentParticipant.participant_id}`,
            monacoEditor.getValue()
          );
        }
      });

      applyEditorLockState();
    });
  }

  function applyEditorLockState() {
    if (!monacoEditor) return;
    const rem = getRemainingSeconds();
    const isLocked =
      Boolean(currentSubmission) ||
      !roundConfig ||
      roundConfig.status !== "running" ||
      rem <= 0;

    monacoEditor.updateOptions({ readOnly: isLocked });
    submitBtn.disabled = isLocked;
    if (isLocked) {
      editorLockBadge.textContent = "● EDITOR LOCKED";
      editorLockBadge.style.color = "#fca5a5";
    } else {
      editorLockBadge.textContent = "● EDITOR UNLOCKED";
      editorLockBadge.style.color = "#00ff66";
    }
  }

  function renderSubmittedScreen() {
    if (!currentSubmission) return;
    document.getElementById("sub-id").textContent = currentSubmission.participant_id;
    document.getElementById("sub-name").textContent = currentSubmission.participant_name;
    document.getElementById("sub-time").textContent = new Date(
      currentSubmission.submitted_at
    ).toLocaleString();
    document.getElementById("sub-duration").textContent = window.formatDuration(
      currentSubmission.completion_seconds
    );
  }

  function renderParticipantRoute() {
    if (!currentParticipant) {
      showOnlyView("participantLogin");
      if (!supabase) {
        showAlert(
          landingAlert,
          "Supabase is not configured yet. Click ⚙ Setup in the top-right to connect your database."
        );
      }
      return;
    }

    if (currentSubmission) {
      renderSubmittedScreen();
      showOnlyView("submitted");
      return;
    }

    const status = roundConfig ? roundConfig.status : "waiting";
    const rem = getRemainingSeconds();

    if (status === "waiting") {
      document.getElementById("waiting-participant-summary").textContent =
        `Participant: ${currentParticipant.participant_name} (${currentParticipant.participant_id}) • Team: ${currentParticipant.team_name}`;
      showOnlyView("waiting");
    } else if (status === "running" && rem > 0) {
      document.getElementById("ws-id").textContent = currentParticipant.participant_id;
      document.getElementById("ws-name").textContent = currentParticipant.participant_name;
      document.getElementById("ws-team").textContent = currentParticipant.team_name;
      document.getElementById("ws-college").textContent = currentParticipant.college_name;
      showOnlyView("workspace");
      initMonacoEditor();
      applyEditorLockState();
    } else {
      applyEditorLockState();
      showOnlyView("expired");
    }
  }

  async function ensureParticipantSession() {
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData?.session) return sessionData.session;

    const { data, error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
    return data.session;
  }

  async function loadExistingParticipantAndSubmission() {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData?.session) return;

    const { data: pRow } = await supabase
      .from("participants")
      .select("*")
      .eq("auth_user_id", sessionData.session.user.id)
      .order("registered_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pRow) {
      currentParticipant = pRow;
      const { data: sRow } = await supabase
        .from("submissions")
        .select("*")
        .eq("participant_uuid", pRow.id)
        .maybeSingle();
      if (sRow) currentSubmission = sRow;
    }
  }

  document.getElementById("participant-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    hideAlert(landingAlert);

    if (!supabase) {
      showAlert(landingAlert, "Please configure Supabase URL & Anon Key using ⚙ Setup first.");
      return;
    }

    const participantName = document.getElementById("participant-name").value.trim();
    const teamName = document.getElementById("team-name").value.trim();
    const collegeName = document.getElementById("college-name").value.trim();
    const participantId = document.getElementById("participant-id").value.trim().toUpperCase();

    if (!participantName || !teamName || !collegeName || !participantId) {
      showAlert(landingAlert, "All fields are required.");
      return;
    }

    const btn = document.getElementById("enter-arena-btn");
    btn.disabled = true;
    btn.textContent = "Authenticating...";

    try {
      const session = await ensureParticipantSession();

      const { data: existingOwn } = await supabase
        .from("participants")
        .select("*")
        .eq("participant_id", participantId)
        .maybeSingle();

      if (existingOwn) {
        currentParticipant = existingOwn;
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from("participants")
          .insert({
            auth_user_id: session.user.id,
            participant_id: participantId,
            participant_name: participantName,
            team_name: teamName,
            college_name: collegeName,
          })
          .select()
          .single();

        if (insErr) {
          if (insErr.code === "23505") {
            throw new Error(
              `Participant ID "${participantId}" is already registered on another session.`
            );
          }
          throw insErr;
        }
        currentParticipant = inserted;
      }

      const { data: subRow } = await supabase
        .from("submissions")
        .select("*")
        .eq("participant_uuid", currentParticipant.id)
        .maybeSingle();

      currentSubmission = subRow || null;
      renderParticipantRoute();
    } catch (err) {
      showAlert(landingAlert, err.message || "Failed to register participant.");
    } finally {
      btn.disabled = false;
      btn.textContent = "Enter Coding Workspace";
    }
  });

  document.getElementById("waiting-logout-btn").addEventListener("click", () => {
    currentParticipant = null;
    currentSubmission = null;
    showOnlyView("participantLogin");
  });

  document.getElementById("format-code-btn").addEventListener("click", () => {
    if (!monacoEditor) return;
    const action = monacoEditor.getAction("editor.action.formatDocument");
    if (action) action.run();
  });

  submitBtn.addEventListener("click", async () => {
    hideAlert(workspaceAlert);
    if (!currentParticipant || !monacoEditor || currentSubmission) return;

    const code = monacoEditor.getValue();
    if (!code.trim()) {
      showAlert(workspaceAlert, "Cannot submit empty code. Please write your C solution first.");
      return;
    }

    if (
      !window.confirm(
        "Are you sure you want to submit your final C code? You cannot edit or resubmit after this."
      )
    ) {
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Submitting...";

    try {
      const { data, error } = await supabase
        .from("submissions")
        .insert({
          participant_uuid: currentParticipant.id,
          participant_id: currentParticipant.participant_id,
          participant_name: currentParticipant.participant_name,
          source_code: code,
          language: "c",
        })
        .select()
        .single();

      if (error) throw error;

      currentSubmission = data;
      applyEditorLockState();
      renderSubmittedScreen();
      showOnlyView("submitted");
    } catch (err) {
      showAlert(
        workspaceAlert,
        err.message || "Submission failed. Ensure the round is still active."
      );
      applyEditorLockState();
    } finally {
      submitBtn.textContent = "Submit Final Code";
    }
  });

  // --------------------------------------------------------------------------
  // ADMIN PORTAL (Inside ONE Single Website)
  // --------------------------------------------------------------------------
  async function verifyAdminSession() {
    if (!supabase) return false;
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData?.session) return false;

    const { data: adminRow } = await supabase
      .from("admins")
      .select("user_id")
      .eq("user_id", sessionData.session.user.id)
      .maybeSingle();

    isAdminAuthenticated = Boolean(adminRow);
    return isAdminAuthenticated;
  }

  async function renderAdminRoute() {
    if (!supabase) {
      showOnlyView("adminLogin");
      showAlert(adminLoginAlert, "Please configure Supabase URL & Anon Key using ⚙ Setup first.");
      return;
    }

    const ok = await verifyAdminSession();
    if (!ok) {
      showOnlyView("adminLogin");
      return;
    }

    showOnlyView("adminDashboard");
    await loadAllAdminData();
    bindAdminRealtime();
  }

  document.getElementById("admin-login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    hideAlert(adminLoginAlert);

    if (!supabase) {
      showAlert(adminLoginAlert, "Please configure Supabase URL & Anon Key using ⚙ Setup first.");
      return;
    }

    const rawUser = document.getElementById("admin-username").value.trim();
    const password = document.getElementById("admin-password").value;
    const email = rawUser.includes("@")
      ? rawUser
      : rawUser.toLowerCase() === "admin"
        ? DEFAULT_ADMIN_EMAIL
        : `${rawUser.toLowerCase()}@slytherin27.jec`;

    const btn = document.getElementById("admin-login-btn");
    btn.disabled = true;
    btn.textContent = "Verifying...";

    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;

      const { data: adminRow, error: admErr } = await supabase
        .from("admins")
        .select("user_id, display_name")
        .eq("user_id", data.user.id)
        .maybeSingle();

      if (admErr || !adminRow) {
        await supabase.auth.signOut();
        throw new Error("Access denied: This account does not have admin permissions.");
      }

      isAdminAuthenticated = true;
      showOnlyView("adminDashboard");
      await loadAllAdminData();
      bindAdminRealtime();
    } catch (err) {
      showAlert(adminLoginAlert, err.message || "Invalid credentials.");
    } finally {
      btn.disabled = false;
      btn.textContent = "Unlock Admin Dashboard";
    }
  });

  document.getElementById("admin-logout-btn").addEventListener("click", async () => {
    if (supabase) await supabase.auth.signOut();
    isAdminAuthenticated = false;
    navigateTo("home");
  });

  function statusBadgeClass(status) {
    if (status === "Correct") return "badge-correct";
    if (status === "Incorrect") return "badge-incorrect";
    if (status === "Needs Review") return "badge-review";
    return "badge-pending";
  }

  function renderAdminStats() {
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
        await loadAllAdminData();
      });
    });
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
        <div style="padding:10px 12px;border:1px solid var(--border-green);border-radius:8px;margin-top:8px;background:rgba(2,10,5,0.85);">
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

  async function loadAllAdminData() {
    if (!supabase || !isAdminAuthenticated) return;

    const [cfgRes, partRes, subRes, evalRes, ecRes] = await Promise.all([
      supabase.from("round_config").select("*").eq("id", 1).single(),
      supabase.from("participants").select("*").order("registered_at", { ascending: false }),
      supabase.from("submissions").select("*").order("submitted_at", { ascending: false }),
      supabase.from("evaluations").select("*"),
      supabase.from("evaluation_config").select("*").eq("id", 1).single(),
    ]);

    if (cfgRes.data) {
      roundConfig = cfgRes.data;
      document.getElementById("duration-minutes").value = Math.max(
        1,
        Math.round(roundConfig.duration_seconds / 60)
      );
      updateGlobalRoundHeader();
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

    renderAdminStats();
    renderSubmissionsTable();
    renderParticipantsTable();
    renderWinnersTable();
  }

  function bindAdminRealtime() {
    if (adminRealtimeBound || !supabase) return;
    adminRealtimeBound = true;

    supabase
      .channel("admin-live-feed")
      .on("postgres_changes", { event: "*", schema: "public", table: "participants" }, () => {
        if (isAdminAuthenticated) loadAllAdminData();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "submissions" }, () => {
        if (isAdminAuthenticated) loadAllAdminData();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "evaluations" }, () => {
        if (isAdminAuthenticated) loadAllAdminData();
      })
      .subscribe();
  }

  // Admin Tab Switching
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

  // Admin Round Controls
  document.getElementById("save-duration-btn").addEventListener("click", async () => {
    const mins = Number(document.getElementById("duration-minutes").value);
    if (!mins || mins < 1 || mins > 240) {
      showAlert(adminAlert, "Duration must be between 1 and 240 minutes.", "error", 5000);
      return;
    }
    const { error } = await supabase
      .from("round_config")
      .update({ duration_seconds: mins * 60, updated_at: new Date().toISOString() })
      .eq("id", 1);
    if (error) showAlert(adminAlert, error.message, "error", 5000);
    else showAlert(adminAlert, `Round duration set to ${mins} minutes.`, "success", 5000);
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
    if (error) showAlert(adminAlert, error.message, "error", 5000);
    else showAlert(adminAlert, "Round 2 is now LIVE!", "success", 5000);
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
    if (error) showAlert(adminAlert, error.message, "error", 5000);
    else showAlert(adminAlert, "Round 2 has been stopped.", "success", 5000);
  });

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
      showAlert(adminAlert, "Reference C solution and test cases saved securely.", "success", 5000);
    } catch (err) {
      showAlert(adminAlert, err.message || "Invalid test cases JSON.", "error", 5000);
    }
  });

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
      if (error) showAlert(adminAlert, error.message, "error", 5000);
      else {
        showAlert(adminAlert, `Marked as ${btn.dataset.status}.`, "success", 5000);
        await loadAllAdminData();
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
    if (error) showAlert(adminAlert, error.message, "error", 5000);
    else {
      showAlert(adminAlert, isWinner ? `Winner Rank #${rankVal} saved.` : "Winner status cleared.", "success", 5000);
      await loadAllAdminData();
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
      await loadAllAdminData();
      showAlert(adminAlert, "Sandbox evaluation complete.", "success", 5000);
    } catch (err) {
      showAlert(
        adminAlert,
        err.message || "Sandbox evaluation failed. Ensure the evaluate-submission Edge Function is deployed.",
        "error",
        6000
      );
    } finally {
      btn.disabled = false;
      btn.textContent = "⚡ Run Sandbox Evaluation";
    }
  });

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

  // --------------------------------------------------------------------------
  // Bootstrap Unified App
  // --------------------------------------------------------------------------
  async function bootstrap() {
    const initialHash = window.location.hash.replace("#", "").toLowerCase();
    const initialRoute =
      initialHash === "participant" || initialHash === "admin" ? initialHash : "home";

    if (!supabase) {
      statusText.textContent = "SETUP REQUIRED";
      if (heroTermStatus) heroTermStatus.textContent = "Connect Supabase via ⚙ Setup to start";
      navigateTo(initialRoute);
      return;
    }

    await syncServerClock();
    await loadExistingParticipantAndSubmission();
    await verifyAdminSession();

    const { data: cfg } = await supabase
      .from("round_config")
      .select("*")
      .eq("id", 1)
      .single();

    if (cfg) {
      roundConfig = cfg;
      updateGlobalRoundHeader();
      startTimerLoop();
    }

    navigateTo(initialRoute);

    // Real-time round status & timer updates for all views
    supabase
      .channel("round-config-live")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "round_config", filter: "id=eq.1" },
        async (payload) => {
          await syncServerClock();
          roundConfig = payload.new;
          updateGlobalRoundHeader();
          if (activeRoute === "participant") renderParticipantRoute();
          if (activeRoute === "admin" && isAdminAuthenticated) loadAllAdminData();
        }
      )
      .subscribe();
  }

  bootstrap();
})();
