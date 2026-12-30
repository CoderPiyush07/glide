// Glide bug-report backend config (Firebase Firestore REST).
//
// LIVE — filled 2026-12-31. See docs/FIREBASE-REPORTS.md. The Web API key is a project identifier, not a
// secret — access is controlled by firestore.rules (create-only for the
// glide_reports collection, no read/update/delete). Still, only ever put
// the Web API key here: never a service-account key or admin credential.
'use strict';

module.exports = {
  firebase: {
    // Firebase project ID, e.g. 'glide-app-12345'
    // (Firebase console -> Project settings -> General -> Project ID).
    projectId: 'glide-91cc5',
    // Web API key, e.g. 'AIza...'
    // (Firebase console -> Project settings -> General -> Web API Key).
    apiKey: 'AIzaSyD-yQgGgq4ITo0EAMf28prdEswP-O9vdWI',
    // Firestore database ID. '(default)' unless you created a named one.
    databaseId: '(default)',
  },
};
