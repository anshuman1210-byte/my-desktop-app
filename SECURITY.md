# Security Policy

## Supported Versions

Security fixes are applied to the latest commit on `main` and released via tagged builds (`v*`).

## Reporting a Vulnerability

**Please do not report security vulnerabilities via public GitHub issues.**

Instead, use GitHub's private vulnerability reporting feature (**Security → Advisories → Report a vulnerability**) on this repository, and include:

- A clear description of the vulnerability and its potential impact.
- Step-by-step reproduction instructions or a minimal proof of concept.
- The affected platform (macOS, iOS, Windows, or Supabase Edge Function / SQL schema).

We aim to acknowledge reports within 72 hours and ship a fix as promptly as possible.

## Security Architecture & Deployment Notes

- **Local-first storage:** Workout history, measurements, and progress photos live in a local SQLite database inside the OS app data directory (`0600` owner-only permissions on Unix/macOS).
- **Encrypted cloud tokens at rest:** Supabase access and refresh tokens are sealed using authenticated Encrypt-then-MAC (`enc:v1:`) with a per-install `0600` `.vault_key`.
- **Supabase RLS & Storage isolation:** All cloud tables enforce strict `TO authenticated` Row Level Security (`(select auth.uid()) = user_id`), and `ironlog-photos` is a private bucket with server-side MIME and size caps.
- **Personal deployments:** If you self-host Supabase strictly for your own devices, disable **Allow new users to sign up** in **Supabase Dashboard → Authentication → Sign In / Providers** after creating your account, and enable **Leaked Password Protection** if available on your plan.
- **Never commit secrets:** Keep `.env.local`, Apple signing certificates (`*.p12`, `*.mobileprovision`), Supabase `service_role` keys, and Apple Watch webhook tokens (`ilaw_*`) out of Git.
