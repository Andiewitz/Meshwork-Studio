// Single source of truth for copy that appears in multiple surfaces
// (Landing marketing + the in-app /dev documentation page).

export const RATE_LIMITING_COPY =
  "The Node API defaults to 100 requests per minute and can be configured with `API_RATE_LIMIT_MAX`. The identity service applies separate per-IP limits using Redis and per-account login lockouts using PostgreSQL. Limits vary by endpoint.";
