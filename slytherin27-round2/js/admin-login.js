// ============================================================================
// SLYTHERIN'27 – BLIND CODE ROUND 2
// Admin Login Controller (Zero hardcoded secrets; uses Supabase Auth + RLS)
// ============================================================================

(function () {
  const DEFAULT_ADMIN_EMAIL = "admin@slytherin27.jec";
  const supabase = window.initSupabaseClient();
  const alertEl = document.getElementById("admin-login-alert");

  function showAlert(msg, type = "error") {
    alertEl.textContent = msg;
    alertEl.className = `alert-banner ${type}`;
    alertEl.classList.remove("hidden");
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
    window.SLYTHERIN_CONFIG.saveConfig(
      document.getElementById("cfg-url").value,
      document.getElementById("cfg-anon").value
    );
    window.location.reload();
  });

  // Redirect if already authenticated as admin
  async function checkExistingAdmin() {
    if (!supabase) return;
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData?.session) return;
    const { data: adminRow } = await supabase
      .from("admins")
      .select("user_id")
      .eq("user_id", sessionData.session.user.id)
      .maybeSingle();
    if (adminRow) {
      window.location.href = "./index.html";
    }
  }

  document.getElementById("admin-login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    alertEl.classList.add("hidden");

    if (!supabase) {
      showAlert("Please configure Supabase URL & Anon Key using ⚙ Setup first.");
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

      window.location.href = "./index.html";
    } catch (err) {
      showAlert(err.message || "Invalid credentials.");
    } finally {
      btn.disabled = false;
      btn.textContent = "Unlock Control Panel";
    }
  });

  checkExistingAdmin();
})();
