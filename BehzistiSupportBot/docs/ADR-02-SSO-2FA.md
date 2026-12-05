# ADR-02 — SSO / 2FA (P0-03)

**Status:** Accepted for pilot  
**Date:** 2026-12-05

## Decision
1. Organizational IdP is `https://my.behzisti.gov.ir` (OIDC authorization code).
2. App implements LoginSSO + VerifySSO; MockSSO until ClientId/Secret arrive.
3. **Mandatory 2FA is enforced by the IdP**, not re-implemented in-app (Behzisti SSO policy).
4. Local auth session is a signed cookie after successful IdP callback.

## Consequences
Pilot acceptance requires IdP 2FA enabled for production users. App verifies presence of SSO session, not OTP codes.
