// Firebase setup for Blossom Store.
// Copy these values from: Firebase console > Project settings > Your apps > SDK setup and configuration > Config.
// These values are public and are safe to appear in the page. Security comes from the Firestore rules.
const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAg7K10h0McavtL1NsykiUjVgACV7dOajo',
  authDomain: 'blossom-5c538.firebaseapp.com',
  projectId: 'blossom-5c538',
  appId: '1:964856723916:web:12acd787f93f4937988569'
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
