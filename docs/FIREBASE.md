# Setting up automatic backup

Automatic backup keeps a copy of each person's log in a Firebase project. You do this once, in the [Firebase console](https://console.firebase.google.com). Until it's done, the app doesn't offer automatic backup and works as it always did.

## 1. Make the project

1. **Create a project.** Name it Gymlog. Google Analytics isn't needed.
2. **Turn on sign-in.** Authentication → Get started → Sign-in method → Email/Password → switch on the first option (not "Email link") → Save.
3. **Create the database.** Firestore Database → Create database.
   - Standard edition.
   - Leave the database ID as `(default)`. The app looks for that name.
   - Pick the location closest to you. **It can't be changed later.**
   - Production mode, which refuses everyone until the next step.
   - Skip scheduled backups. They need a paid plan.

## 2. Publish the security rules

These decide who can read what, so nothing works until they are published. Each person reaches their own log and nobody else's.

1. Firestore Database → Rules.
2. Replace everything there with the contents of [`firestore.rules`](../firestore.rules).
3. Publish.

Or from a computer with this repository: `npx firebase-tools@15.15.0 login`, then `npx firebase-tools@15.15.0 deploy --only firestore:rules --project <your project ID>`.

Do this again whenever `firestore.rules` changes. Deploying the app doesn't publish them.

## 3. Connect the app

1. Project settings (the cog) → General → Your apps → the web icon `</>`. Name it Gymlog. Firebase Hosting isn't needed.
2. Copy `apiKey` and `projectId` into `src/firebase-config.js`, and deploy.

Both are meant to be public. They say which project to talk to, and the rules do the protecting. **Never put a service account file or private key in this repository.** The app doesn't need one.

## Good to do

- **Only for yourself?** Once you have your account, switch off new ones: Authentication → Settings → User actions, clear "Enable create (sign-up)". Otherwise anyone who finds the app can make an account and use up your free limits. Leave "Enable delete" on, or "Delete my account" stops working.
- **Limit the key to your site:** Google Cloud console → APIs & Services → Credentials → the browser key → Application restrictions → Websites → add `https://psparmeet14.github.io/*`. Leave out `/gymlog`: browsers send only the first part of the address, so a longer one blocks everybody. Keep the list of allowed APIs as it is.

## Limits of the free plan

Per day: 50,000 documents read, 20,000 written and 20,000 deleted, and 150 emails for a new password. In total: 1 GiB stored. A session is one document, and opening the app reads at least three. When a limit is reached, the app says so and tries again later. Nothing is charged without a paid plan.

## If something doesn't work

| The app says | Likely reason |
|---|---|
| Your account didn't accept the changes | The rules in step 2 aren't published |
| This copy of Gymlog doesn't take new accounts | Email/Password is off (step 1), or new accounts are |
| Something went wrong | The database is missing or isn't called `(default)`, the key or project ID has a typo, or the key is limited to another address |

## Tests

`npm run test:sync` runs the app against Firebase's own emulators on your computer. It needs Java 21, and never touches the real project.
