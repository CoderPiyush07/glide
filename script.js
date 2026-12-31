// Glide landing page — minimal enhancement only.
// The page works fully without JavaScript.
(function () {
  "use strict";
  // Close other FAQ items when one opens (accordion behaviour).
  var items = document.querySelectorAll(".faq details");
  items.forEach(function (item) {
    item.addEventListener("toggle", function () {
      if (!item.open) return;
      items.forEach(function (other) {
        if (other !== item) other.open = false;
      });
    });
  });
})();
