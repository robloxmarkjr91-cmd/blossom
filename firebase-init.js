// Firebase setup for Blossom Store.
// Copy these values from: Firebase console > Project settings > Your apps > SDK setup and configuration > Config.
// These values are public and are safe to appear in the page. Security comes from the Firestore rules.
const FIREBASE_CONFIG = {
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT.firebaseapp.com',
  projectId: 'YOUR_PROJECT',
  appId: 'YOUR_APP_ID'
};

firebase.initializeApp(FIREBASE_CONFIG);

const auth = firebase.auth();
const db = firebase.firestore();
const FieldValue = firebase.firestore.FieldValue;

// Collections used by the store:
//   products/{itemId}         { name, category, price, desc, tag, active, order }   (managed in the console)
//   link_codes/{key}          { discordId, createdAt, used, usedBy, usedAt }        (written by Kaira)
//   discord_links/{discordId} { websiteUserId, linkedAt }
//   kaira_points/{discordId}  { points, owned: [itemId] }                           (Kaira adds points here)
