# Connect the working hours pages to Firebase (shared database)

Until this is done, everything is saved only in each person's own browser (test mode).

## 1. Create the project (free)
1. Go to https://console.firebase.google.com and sign in with the company Google account.
2. **Add project** → name it `autosquad-portal` → you can turn Google Analytics off → **Create project**.

## 2. Turn on sign-in
1. **Build → Authentication → Get started**.
2. **Sign-in method → Email/Password → Enable → Save** (leave "Email link" off).
3. **Settings → Authorized domains → Add domain**: add `www.autosquadtech.com` and `autosquadtech.com`.

## 3. Create the database
1. **Build → Firestore Database → Create database**.
2. Location: **asia-south1 (Mumbai)** → **Start in production mode** → **Create**.
3. Open the **Rules** tab, delete what is there, paste everything from `firestore.rules`, click **Publish**.

## 4. Get the settings and paste them into the website
1. Click the gear icon → **Project settings** → under **Your apps** click the **</>** (Web) icon.
2. Nickname `website` → **Register app** (no hosting needed).
3. Copy the values shown in `firebaseConfig` into `firebase-config.js` (apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId).
4. Commit & push.

These values are meant to be public; the security rules are what protect the data.

## How accounts work
- Each employee's first sign-in with `info1234` creates their account automatically.
- **Change password** then works on every device.
- Only `suraj.sanga` can open the Admin overview and approve holidays.
- Test on the live site (https://www.autosquadtech.com/signin.html). Firebase sign-in does not work when a page is opened by double-clicking the file.
