// @ts-check
/* Which Firebase project keeps the automatic backups. These values identify the project and aren't secret: firestore.rules decides who can read what.
   While `apiKey` is empty the app doesn't offer automatic backup. Setting a project up is described in docs/FIREBASE.md. */
export const FIREBASE = {
  apiKey: 'AIzaSyBbsEWtX1gbofyNcxdylpdGm0xvzK9Ug_I',
  projectId: 'gymlog-d0564',
  accounts: 'https://identitytoolkit.googleapis.com/v1',
  tokens: 'https://securetoken.googleapis.com/v1',
  documents: 'https://firestore.googleapis.com/v1',
};
