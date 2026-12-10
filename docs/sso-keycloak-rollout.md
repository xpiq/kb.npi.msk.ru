# Outline SSO rollout through the existing Keycloak

Status: OIDC enabled and pilot login verified on 2026-10-14. Email login remains
enabled as the recovery path. Do not bypass LDAP or create authentication rows
directly for the remaining users.

## Verified current state

- Outline: `https://wiki.npi.msk.ru`, one team (`No Problem IT`) and four active
  users. One enabled `oidc` authentication provider is attached to that same
  team.
- Existing email/SMTP sign-in is the recovery path and must remain enabled
  throughout the rollout.
- Keycloak: `26.8.0`, realm `master`, issuer
  `https://sso.npi.msk.ru/realms/master`.
- OIDC discovery is healthy at
  `https://sso.npi.msk.ru/realms/master/.well-known/openid-configuration`.
- Keycloak has a confidential `outline` client with only the standard
  authorization-code flow enabled.
- Outline 1.10.1 requires an `email` claim. To attach an SSO identity to an
  existing account it also requires `email_verified=true` and a unique,
  case-insensitive exact email match.
- The pilot account now has an exact verified email. The remaining candidates
  are handled individually because their directory email state differs.

## Mapping to confirm

| Existing Outline account | Proposed Keycloak account | Current result | Required decision/action |
| --- | --- | --- | --- |
| Pilot administrator | Matching Keycloak account | Linked and verified | No action |
| LDAP member with matching email | Confirmed account | Ready for first login | Verify that login links the existing Outline account |
| Member with different email | Confirmed account | Email mismatch | Align and verify the address before first login |
| Member without a confirmed match | Unidentified | Email login remains available | Confirm the identity before linking |

Do not create rows directly in `user_authentications`. After confirmation,
Outline will create the association itself on the first successful OIDC login
and store the stable Keycloak `sub` identifier. Later email changes will then
not break the association.

## Deployed Keycloak client

The deployed confidential OpenID Connect client has:

- Client ID: `outline`
- Client authentication: enabled
- Standard flow: enabled
- Direct access grants, implicit flow and service accounts: disabled
- Root/Home URL: `https://wiki.npi.msk.ru`
- Valid redirect URI: `https://wiki.npi.msk.ru/auth/oidc.callback`
- Valid post-logout redirect URI: `https://wiki.npi.msk.ru/*`
- Web origin: `https://wiki.npi.msk.ru`
- Client scopes: `openid profile email`
- PKCE: `S256`

The returned claims must include `sub`, `email`, `email_verified`, `name` and
`preferred_username`. Test them for the pilot account before changing any
other user.

## Deployed Outline configuration

Use automatic discovery and keep the client secret outside Git:

```dotenv
OIDC_ISSUER_URL=https://sso.npi.msk.ru/realms/master
OIDC_CLIENT_ID=outline
OIDC_CLIENT_SECRET_FILE=/run/secrets/outline_oidc_client_secret
OIDC_DISPLAY_NAME=NPI SSO
OIDC_USERNAME_CLAIM=preferred_username
OIDC_SCOPES=openid profile email
OIDC_DISABLE_REDIRECT=true
```

Mount `/run/secrets/outline_oidc_client_secret` read-only into the Outline
container. `OIDC_DISABLE_REDIRECT=true` keeps the existing email sign-in visible
as the recovery path. Back up `docker.env`, the Compose file and PostgreSQL
before changing the runtime configuration, then recreate only the Outline
container.

## Activation record and remaining sequence

1. Backups were taken before activation for both Keycloak and Outline.
2. The client secret is mounted from
   `/opt/outline/outline-ru/secrets/outline_oidc_client_secret` and is not in
   Git or `docker.env`.
3. Only `outline-ru-outline-1` was recreated. PostgreSQL, Redis and the QR
   service were left running.
4. The existing admin session started the OIDC flow as `pk`, attaching the
   provider to the existing `No Problem IT` team.
5. A separate private browser login through `NPI SSO` succeeded. The resulting
   Outline user ID is still
   `existing ID`, the role is still `admin`, and the
   user remains in team `existing ID`.
6. Database verification found exactly one OIDC provider, one pilot
   authentication link, four active users, and one team; no duplicate user or
   team was created.
7. Correct each remaining identity at its source and test one member at a time,
   verifying after every first login that no fifth Outline user appears.
8. Leave email sign-in enabled until all mapped users have completed a
   successful SSO login and the backup admin path has been tested.

## Stop and rollback conditions

Stop immediately if Outline creates a new team, creates a duplicate user,
changes an existing role, or Keycloak omits/does not verify the email claim.
Keep the original browser session open, remove the OIDC environment variables,
restore the previous Compose configuration, and recreate only the Outline
container. The existing SMTP login remains usable; do not delete users or edit
authentication rows as part of rollback.

## References

- Outline OIDC configuration: https://docs.getoutline.com/s/hosting/doc/oidc-8CPBm6uC0I
- Outline environment sample: https://github.com/outline/outline/blob/main/.env.sample
