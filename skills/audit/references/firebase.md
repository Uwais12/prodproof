# Firebase (Firestore, Realtime Database, Storage, Auth)

Firebase is called straight from the browser, so **Security Rules are the access control**. The web config (`apiKey`, `projectId`, …) is public by design; it is not a secret and not a finding. Check the Firebase docs for exact rule syntax; do not rely on memory for edge cases.

## What goes wrong

| Class | What it looks like | Severity |
|---|---|---|
| Open rules | `allow read, write: if true;` or test-mode rules (`request.time < timestamp.date(...)`) still deployed | critical |
| Signed-in is not authorised | `allow read, write: if request.auth != null;` on user data: any account reads everyone's documents | critical |
| No ownership in rules | rules never compare `request.auth.uid` with the document's owner field or path | critical |
| Client-set roles | `isAdmin`, `role` or `plan` stored in a document the user can write | critical |
| Unvalidated writes | no checks on `request.resource.data` (types, size, immutable owner field) | important |
| Storage rules open | uploads readable or writable by anyone; no size or content-type limit | critical / important |
| Admin SDK on user input | Cloud Functions or a server using `firebase-admin` (bypasses rules) with a uid or path taken from the request | critical |
| Callable/HTTP functions without auth | `onRequest` handlers with no token check; `onCall` not checking `request.auth` | critical |
| Service account in the client | `private_key` or a service-account JSON in the bundle or under a public env prefix | critical |

## How to probe

1. **Read the rules:** `firestore.rules`, `database.rules.json`, `storage.rules` (paths are in `firebase.json`). If they are not in the repo, ask the user to export them; the deployed rules are what counts.
2. **Use the emulator, not the live project:** `firebase emulators:start --only firestore,auth,storage`, and the `@firebase/rules-unit-testing` package to run each read and write as: nobody, user A on A's data, user B on A's data. Keep these as committed tests.
3. **For each collection:** get one document, list the collection, create, update (including changing the owner field), delete; as nobody and as the wrong user. Each must be denied unless the app means it to be public.
4. **Functions:** call each HTTP function with no `Authorization` header and with user B's token for user A's resource.
5. **Bundle:** `scan-bundle.mjs` for private keys.

## What a fix looks like

```
match /invoices/{id} {
  allow read, update, delete: if request.auth != null && request.auth.uid == resource.data.ownerId;
  allow create: if request.auth != null && request.auth.uid == request.resource.data.ownerId;
}
```

- Roles and plans live where the user cannot write them (custom claims set by a server, or a collection with `allow write: if false`).
- Server code verifies the ID token and uses the uid from the token, never from the request body.
- App Check reduces abuse from scripts; it does not replace rules.
- Human-only steps (deploying rules to the live project, rotating a service account) go to `MANUAL.md`.
