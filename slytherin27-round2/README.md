# SLYTHERIN'27 – WIE TECHNICAL EVENT | CODE SWAP – ROUND 2

Hosted at **Jeppiaar Engineering College**.

A **single-website** pure HTML/CSS/JS + Supabase competition platform featuring a continuous **Neon-Green Cyber Snake + Matrix Rain + Particle** animated canvas background across all views:
- **Main Landing Page** (`index.html#home`) — SLYTHERIN'27 emblem, WIE Technical Event badge, CODE SWAP – ROUND 2 status terminal, and two access options (**Participant Login** and **Admin Login**).
- **Participant Portal** (`index.html#participant`) — Registration/login with Name, Team Name, College Name, and Unique Participant ID, waiting room, visible **Monaco C Editor** (neon-green hacker theme) with syntax highlighting, line numbers, auto-indentation, C formatting, server-synced countdown timer, and one-time final submission lock.
- **Admin Portal** (`index.html#admin`) — Secure Supabase Auth admin login and live Control Dashboard inside the same website: Start/Stop Round 2, set countdown duration, live participant & submission feed, side-by-side reference code comparison, automated C sandbox evaluation, manual verdict & winner selection, and CSV export.

---

## 1. Event Logo Setup
Place your official SLYTHERIN'27 logo image at:
```text
assets/slytherin27-logo.png
```
If the file is not present, the interface automatically displays a styled neon-green `SLYTHERIN'27` serpent SVG emblem.

---

## 2. Supabase Database Setup

1. Create a new project at [supabase.com](https://supabase.com).
2. Enable **Anonymous Sign-Ins** in **Authentication -> Providers -> Anonymous Sign-ins** (used for participant session isolation via RLS).
3. Open **SQL Editor** in your Supabase Dashboard and run the entire contents of [`supabase/schema.sql`](./supabase/schema.sql).

### Create the Admin Account (`admin` / `Slytherin@27Admin`)
1. In Supabase Dashboard, go to **Authentication -> Users -> Add User -> Create New User**.
2. Enter:
   - **Email:** `admin@slytherin27.jec`
   - **Password:** `Slytherin@27Admin`
   - Check **Auto Confirm User**.
3. Copy the newly created user's **User UID** and run this SQL in the **SQL Editor**:
```sql
INSERT INTO public.admins (user_id, username, email, display_name)
VALUES ('PASTE_USER_UID_HERE', 'admin', 'admin@slytherin27.jec', 'Event Admin')
ON CONFLICT (user_id) DO NOTHING;
```
4. You can now log in via **Admin Login** on the main website using username `admin` and password `Slytherin@27Admin`.

---

## 3. Deploy Secure Server-Side C Evaluation (Edge Function)

Untrusted C code is never executed in the browser. The Edge Function [`supabase/functions/evaluate-submission/index.ts`](./supabase/functions/evaluate-submission/index.ts) verifies admin JWT permissions and dispatches code to an isolated Judge0 or Piston sandbox.

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_ID
supabase secrets set SANDBOX_PROVIDER=judge0 JUDGE0_API_URL=https://ce.judge0.com
supabase functions deploy evaluate-submission
```

---

## 4. Connect & Host the Single Website

1. Open [`js/config.js`](./js/config.js) and replace `DEFAULT_SUPABASE_URL` and `DEFAULT_SUPABASE_ANON_KEY` with your project's **Project URL** and **anon public key** (or click **⚙ Setup** in the top-right corner of the page).
2. Deploy the `slytherin27-round2` folder to **Netlify**, **Vercel**, **Cloudflare Pages**, or **GitHub Pages**, or serve locally over HTTP:
   - Main Website: `index.html`
   - Participant Direct Hash: `index.html#participant`
   - Admin Direct Hash: `index.html#admin`
