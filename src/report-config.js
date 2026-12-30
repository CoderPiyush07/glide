// Glide bug-report backend config (Firebase Firestore REST).
//
// PLACEHOLDER — intentionally empty. While projectId/apiKey are empty the
// in-app form shows "backend not configured", disables Send, and offers
// "Copy report text" instead. It never pretends a report was sent.
//
// To enable: follow docs/FIREBASE-REPORTS.md, then fill in the two values
// below and rebuild. The Web API key is a project identifier, not a
// secret — access is controlled by firestore.rules (create-only for the
// glide_reports collection, no read/update/delete). Still, only ever put
// the Web API key here: never a service-account key or admin credential.
'use strict';

module.exports = {
  firebase: {
    // Firebase project ID, e.g. 'glide-app-12345'
    // (Firebase console -> Project settings -> General -> Project ID).
    projectId: '',
    // Web API key, e.g. 'AIza...'
    // (Firebase console -> Project settings -> General -> Web API Key).
    apiKey: '',
    // Firestore database ID. '(default)' unless you created a named one.
    databaseId: '(default)',
  },
};
