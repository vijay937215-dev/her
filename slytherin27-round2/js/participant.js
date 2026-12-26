// ============================================================================
// SLYTHERIN'27 – BLIND CODE ROUND 2
// Participant Page & Visible Monaco C Workspace Controller
// ============================================================================

(function () {
  const DEFAULT_C_TEMPLATE = `#include <stdio.h>

int main(void) {
    // Write your C program here.
    // The question and expected output are provided on paper.
    
    return 0;
}
`;

  let supabase = window.initSupabaseClient();
  let currentParticipant = null;
  let currentSubmission = null;
  let roundConfig = null;
  let serverOffsetMs = 0;
  let timerInterval = null;
  let monacoEditor = null;
  let editorInitialized = false;

  // DOM Elements
  const views = {
    landing: document.getElementById("landing-view"),
    waiting: document.getElementById("waiting-view"),
    workspace: document.getElementById("workspace-view"),
    submitted: document.getElementById("submitted-view"),
    expired: document.getElementById("expired-view"),
  };

  const statusPill = document.getElementById("round-status-pill");
  const statusText = document.getElementById("round-status-text");
  const heroTermStatus = document.getElementById("hero-terminal-status");
  const timerEl = document.getElementById("countdown-timer");
  const landingAlert = document.getElementById("landing-alert");
  const workspaceAlert = document.getElementById("workspace-alert");
  const editorLockBadge = document.getElementById("editor-lock-badge");
  const submitBtn = document.getElementById("submit-code-btn");

  function showView(name) {
    Object.entries(views).forEach(([k, el]) => {
      if (el) el.classList.toggle("hidden", k !== name);
    });
  }

  function showAlert(el, message, type = "error") {
    if (!el) return;
    el.textContent = message;
    el.className = `alert-banner ${type}`;
    el.classList.remove("hidden");
  }

  function hideAlert(el) {
    if (el) el.classList.add("hidden");
  }

  // Setup Modal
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
    const url = document.getElementById("cfg-url").value;
    const anon = document.getElementById("cfg-anon").value;
    window.SLYTHERIN_CONFIG.saveConfig(url, anon);
    window.location.reload();
  });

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

  function initMonacoEditor() {
    if (editorInitialized) return;
    editorInitialized = true;

    require.config({
      paths: { vs: "https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.52.2/min/vs" },
    });

    require(["vs/editor/editor.main"], () => {
      monaco.editor.defineTheme("slytherin-cyber", {
        base: "vs-dark",
        inherit: true,
        rules: [
          { token: "comment", foreground: "7c6f9f", fontStyle: "italic" },
          { token: "keyword", foreground: "c084fc", fontStyle: "bold" },
          { token: "string", foreground: "6ee7b7" },
          { token: "number", foreground: "f9a8d4" },
          { token: "type", foreground: "a855f7" },
        ],
        colors: {
          "editor.background": "#07060f",
          "editor.foreground": "#f8fafc",
          "editorLineNumber.foreground": "#6b5b95",
          "editorLineNumber.activeForeground": "#c084fc",
          "editor.selectionBackground": "#4c1d9588",
          "editor.lineHighlightBackground": "#1a1333",
          "editorCursor.foreground": "#a855f7",
        },
      });

      const draftKey = currentParticipant
        ? `slytherin27_draft_${currentParticipant.participant_id}`
        : "slytherin27_draft";
      const savedCode = localStorage.getItem(draftKey) || DEFAULT_C_TEMPLATE;

      monacoEditor = monaco.editor.create(document.getElementById("monaco-editor-container"), {
        value: savedCode,
        language: "c",
        theme: "slytherin-cyber",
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
      editorLockBadge.style.color = "#6ee7b7";
    }
  }

  function updateRoundUI() {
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

    // Route current participant to the appropriate screen
    if (!currentParticipant) {
      showView("landing");
      return;
    }

    if (currentSubmission) {
      renderSubmittedScreen();
      showView("submitted");
      return;
    }

    if (status === "waiting") {
      document.getElementById("waiting-participant-summary").textContent =
        `Participant: ${currentParticipant.participant_name} (${currentParticipant.participant_id}) • Team: ${currentParticipant.team_name}`;
      showView("waiting");
    } else if (status === "running" && rem > 0) {
      document.getElementById("ws-id").textContent = currentParticipant.participant_id;
      document.getElementById("ws-name").textContent = currentParticipant.participant_name;
      document.getElementById("ws-team").textContent = currentParticipant.team_name;
      document.getElementById("ws-college").textContent = currentParticipant.college_name;
      showView("workspace");
      initMonacoEditor();
      applyEditorLockState();
    } else {
      applyEditorLockState();
      showView("expired");
    }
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
        currentParticipant &&
        !currentSubmission &&
        roundConfig.status === "running" &&
        rem <= 0
      ) {
        applyEditorLockState();
        showView("expired");
      }
    }, 500);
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

  // Form Submit: Register / Enter Arena
  document.getElementById("participant-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    hideAlert(landingAlert);

    if (!supabase) {
      showAlert(landingAlert, "Please configure Supabase URL & Anon Key using the ⚙ Setup button first.");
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

      // Check if this browser session already owns this participant_id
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
      updateRoundUI();
    } catch (err) {
      showAlert(landingAlert, err.message || "Failed to register participant.");
    } finally {
      btn.disabled = false;
      btn.textContent = "Enter Coding Workspace";
    }
  });

  // Switch Participant (only before submission)
  document.getElementById("waiting-logout-btn").addEventListener("click", async () => {
    currentParticipant = null;
    currentSubmission = null;
    showView("landing");
  });

  // Format C Code Button
  document.getElementById("format-code-btn").addEventListener("click", () => {
    if (!monacoEditor) return;
    const action = monacoEditor.getAction("editor.action.formatDocument");
    if (action) action.run();
  });

  // Final Code Submission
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
      showView("submitted");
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

  // Bootstrap
  async function bootstrap() {
    if (!supabase) {
      statusText.textContent = "SETUP REQUIRED";
      showAlert(
        landingAlert,
        "Supabase is not configured yet. Click ⚙ Setup in the top-right to connect your database.",
        "error"
      );
      return;
    }

    await syncServerClock();
    await loadExistingParticipantAndSubmission();

    const { data: cfg } = await supabase
      .from("round_config")
      .select("*")
      .eq("id", 1)
      .single();

    if (cfg) {
      roundConfig = cfg;
      updateRoundUI();
      startTimerLoop();
    }

    // Real-time round status & timer updates from Admin
    supabase
      .channel("round-config-live")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "round_config", filter: "id=eq.1" },
        async (payload) => {
          await syncServerClock();
          roundConfig = payload.new;
          updateRoundUI();
        }
      )
      .subscribe();
  }

  bootstrap();
})();
