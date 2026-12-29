# The reference for a sealed secret

`label.mjs` is the working reference of issue 177 of SovereignWebsite/Issues__Send, copied unchanged. SHA-256
`1af99606274330393632b3061dac0099ac76cbd91ae40496e426986fe9debbd3`. It is here so that `tests/secret.test.mjs` can check
that `send/send-secret.js` and the reference make the same bytes and open each other's secrets. No page loads it.

It is a design for review. It is not approved for security (issue 173).
