// XClip composer module — native-X reply / quote composer for the XClip overlay.
//
// window.XClipComposer.open({ mode: 'reply' | 'quote', tweet, anchorEl, container, onPosted, onClose })
// See README-integration.md. Plain JS, no build step. Talks to X's own web APIs with the
// user's session exactly like x.com's web client does (operations, variables and
// endpoints were read out of X's web bundles on 2026-12-10; queryIds are re-read at runtime).
(() => {
  'use strict';
  if (globalThis.XClipComposer) return;

  // X's own icon set (data-icon names from the web bundle), viewBox 0 0 24 24.
  const ICONS = {"arrow-left":[{"d":"m12.41 6-5 5H20v2H7.41l5 5L11 19.41 3.59 12 11 4.59z"}],"gif":[{"d":"M8.62 9.25c.77 0 1.54.34 2.05.95l-1.03.85a1.6 1.6 0 0 0-1.02-.43A1.4 1.4 0 0 0 7.26 12c0 .77.6 1.37 1.36 1.38.26 0 .51-.1.68-.18v-.51H8.28v-1.03h2.39v2.14c-.51.6-1.2.95-2.05.95A2.7 2.7 0 0 1 5.9 12a2.7 2.7 0 0 1 2.72-2.75m4.51 5.5H11.7v-5.5h1.44zm4.77-5.5v1.46h-2.3v.86h1.7v1.46h-1.7v1.72h-1.44v-5.5z"},{"fillRule":"evenodd","d":"M14.1 2.5q1.65-.02 2.7.06c.74.06 1.38.18 1.97.48a5 5 0 0 1 2.19 2.19c.3.6.42 1.23.48 1.96q.08 1.06.06 2.71v4.2q.02 1.65-.06 2.7a5 5 0 0 1-.48 1.97 5 5 0 0 1-2.19 2.19c-.6.3-1.23.42-1.96.48q-1.06.08-2.71.06H9.9q-1.65.02-2.7-.06a5 5 0 0 1-1.97-.48 5 5 0 0 1-2.19-2.19c-.3-.6-.42-1.23-.48-1.96q-.07-1.06-.06-2.71V9.9q-.02-1.65.06-2.7c.06-.74.18-1.38.48-1.97a5 5 0 0 1 2.19-2.19c.6-.3 1.23-.42 1.96-.48q1.06-.07 2.71-.06zm-4.2 2c-1.14 0-1.93 0-2.55.05-.6.05-.95.14-1.21.28a3 3 0 0 0-1.31 1.3 3 3 0 0 0-.28 1.22c-.05.62-.05 1.41-.05 2.55v4.2c0 1.14 0 1.93.05 2.55.05.6.14.95.28 1.21a3 3 0 0 0 1.3 1.31c.27.14.62.23 1.22.28.62.05 1.41.05 2.55.05h4.2c1.14 0 1.93 0 2.55-.05.6-.05.95-.14 1.21-.28a3 3 0 0 0 1.31-1.3c.14-.27.23-.62.28-1.22.05-.62.05-1.41.05-2.55V9.9c0-1.14 0-1.93-.05-2.55a3 3 0 0 0-.28-1.21 3 3 0 0 0-1.3-1.31 3 3 0 0 0-1.22-.28c-.62-.05-1.41-.05-2.55-.05z","clipRule":"evenodd"}],"emoji-smile":[{"d":"m8.69 13.45.21.37a3.7 3.7 0 0 0 3.1 1.65 3.7 3.7 0 0 0 3.31-2.01l1.38.58-.24.55A5 5 0 0 1 12 17.28a5 5 0 0 1-4.69-3.23zM9.25 8c.83 0 1.5.8 1.5 1.9s-.67 1.85-1.5 1.85-1.5-.75-1.5-1.85S8.42 8 9.25 8m5.5 0c.83 0 1.5.8 1.5 1.9s-.67 1.85-1.5 1.85-1.5-.75-1.5-1.85.67-1.9 1.5-1.9"},{"fillRule":"evenodd","d":"M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20m0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16","clipRule":"evenodd"}],"search":[{"fillRule":"evenodd","d":"M10.75 1.75a9 9 0 0 1 7.03 14.62l4.43 4.42-1.42 1.42-4.42-4.43a9 9 0 1 1-5.62-16.03m0 2a7 7 0 1 0 0 14 7 7 0 0 0 0-14","clipRule":"evenodd"}],"close-md":[{"d":"M18.7 6.7 13.42 12l5.3 5.3-1.42 1.4-5.3-5.29-5.28 5.3-1.42-1.42L10.6 12 5.3 6.7l1.42-1.4L12 10.58l5.3-5.3z"}],"close-sm":[{"d":"M17.7 7.7 13.42 12l4.3 4.3-1.42 1.4-4.3-4.28-4.3 4.3-1.4-1.42 4.28-4.3-4.3-4.3L7.7 6.3l4.3 4.28 4.3-4.3z"}],"checkmark":[{"d":"M19.4 6.32 9.64 18.95 4.1 14.1l1.32-1.5 3.95 3.46L17.82 5.1z"}],"clock":[{"d":"m13 11.32 4.37 1.75-.74 1.86L11 12.68V6.5h2z"},{"fillRule":"evenodd","d":"M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20m0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16","clipRule":"evenodd"}],"checkmark-circle-fill":[{"fillRule":"evenodd","d":"M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20m-1.37 11.54-1.96-1.78-1.34 1.48 3.54 3.22 5.41-6.84-1.56-1.24z","clipRule":"evenodd"}],"people":[{"fillRule":"evenodd","d":"M7 12a7 7 0 0 1 7 7v2H0v-2a7 7 0 0 1 7-7m0 2a5 5 0 0 0-5 5h10a5 5 0 0 0-5-5","clipRule":"evenodd"},{"d":"M17 12a7 7 0 0 1 7 7v2h-8.5v-2H22a5 5 0 0 0-7.64-4.25 9 9 0 0 0-1.2-1.6A7 7 0 0 1 17 12"},{"fillRule":"evenodd","d":"M7 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8m0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4m10-2a4 4 0 1 1 0 8 4 4 0 0 1 0-8m0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4","clipRule":"evenodd"}],"at":[{"d":"M7.12 11.38c.36-2.55 2.52-4.59 5.05-4.23 1 .14 1.85.63 2.48 1.34l1.75.25-.5 3.45a2.2 2.2 0 0 0 2 2.53c.88.08 1.56-.35 1.77-.95.19-.57.33-1.18.33-1.77a8 8 0 1 0-3.79 6.8l1.05 1.7A10 10 0 1 1 22 12c0 .88-.2 1.73-.44 2.42-.58 1.7-2.3 2.43-3.84 2.29a4.2 4.2 0 0 1-2.93-1.59 4.3 4.3 0 0 1-3.99 1.72c-2.52-.36-4.03-2.91-3.68-5.46m4.77-2.25c-1.2-.17-2.55.82-2.79 2.53-.24 1.7.79 3.03 1.98 3.2 1.2.17 2.55-.82 2.79-2.53s-.79-3.03-1.98-3.2"}],"chevron-down-sm":[{"d":"M17.91 11 12 16.91 6.09 11 7.5 9.59l4.5 4.5 4.5-4.5z"}],"close-lg":[{"d":"M19.7 5.7 13.42 12l6.3 6.3-1.42 1.4-6.3-6.29-6.28 6.3-1.42-1.42L10.6 12 4.3 5.7l1.42-1.4L12 10.58l6.3-6.3z"}],"person-following":[{"d":"m21.89 16.22-4.14 6.21-3.65-2.73 1.2-1.6 1.95 1.47 2.97-4.46zM12 12.25c2 0 3.83.74 5.23 1.95l-1.12 1.68A6 6 0 0 0 6 20h6v2H4v-1.75a8 8 0 0 1 8-8"},{"fillRule":"evenodd","d":"M12 2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9m0 2a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5","clipRule":"evenodd"}],"globe":[{"d":"M20 12c0-1.58-.46-3.05-1.25-4.29l-2.26.87 1.68 2.35.24.34-.44 2.6 1.58.78q.44-1.25.45-2.65M9.15 10.62l.43 2.16.02.1v2.88l.24.12.75-3.34.8-1.07-2.23-.9zm1.67-6.53A8 8 0 0 0 6 6.72L8.04 7.9l.6-1.6.13-.36.35-.18L10.63 5zM4 12a8 8 0 0 0 14.65 4.44L15.75 15l.55-3.24-2.95-4.12 4.04-1.55a8 8 0 0 0-4.52-2.04l-.48 2.3-2.02 1.02-.5 1.34 4.69 1.87-2.12 2.82-1.2 5.42L7.6 17v-3.93l-.47-2.33-.06-.28.1-.27.15-.4-2.46-1.4A8 8 0 0 0 4 12m18 0a10 10 0 1 1-20 0 10 10 0 0 1 20 0"}],"photo":[{"d":"M15 7a2 2 0 1 1 0 4 2 2 0 0 1 0-4"},{"fillRule":"evenodd","d":"M14.1 2.5q1.65-.02 2.7.06c.74.06 1.38.18 1.97.48a5 5 0 0 1 2.19 2.19c.3.6.42 1.23.48 1.96q.08 1.06.06 2.71v4.2q.02 1.65-.06 2.7a5 5 0 0 1-.48 1.97 5 5 0 0 1-2.19 2.19c-.6.3-1.23.42-1.96.48q-1.06.08-2.71.06H9.9q-1.65.02-2.7-.06a5 5 0 0 1-1.97-.48 5 5 0 0 1-2.19-2.19c-.3-.6-.42-1.23-.48-1.96q-.07-1.06-.06-2.71V9.9q-.02-1.65.06-2.7c.06-.74.18-1.38.48-1.97a5 5 0 0 1 2.19-2.19c.6-.3 1.23-.42 1.96-.48q1.06-.07 2.71-.06zM4.5 15.44q.01.7.05 1.2c.05.61.14.96.28 1.22a3 3 0 0 0 1.3 1.31c.27.14.62.23 1.22.28.62.05 1.41.05 2.55.05h5.18l-7.12-7.13zM9.9 4.5c-1.14 0-1.93 0-2.55.05-.6.05-.95.14-1.21.28a3 3 0 0 0-1.31 1.3 3 3 0 0 0-.28 1.22c-.05.62-.05 1.41-.05 2.55v2.87l3.54-3.14 9.63 9.63.2-.09a3 3 0 0 0 1.3-1.3c.14-.27.23-.62.28-1.22.05-.62.05-1.41.05-2.55V9.9c0-1.14 0-1.93-.05-2.55a3 3 0 0 0-.28-1.21 3 3 0 0 0-1.3-1.31 3 3 0 0 0-1.22-.28c-.62-.05-1.41-.05-2.55-.05z","clipRule":"evenodd"}],"bulleted-list":[{"d":"M5.5 13.5C3.6 13.5 2 15.1 2 17s1.6 3.5 3.5 3.5S9 18.9 9 17s-1.6-3.5-3.5-3.5m0 5.2c-1 0-1.8-.8-1.8-1.8s.8-1.8 1.8-1.8 1.8.8 1.8 1.8-.8 1.8-1.8 1.8M22 8H12V6h10zM5.5 3.5C3.6 3.5 2 5.1 2 7s1.6 3.5 3.5 3.5S9 8.9 9 7 7.4 3.5 5.5 3.5m0 5.2c-1 0-1.8-.8-1.8-1.8s.8-1.8 1.8-1.8 1.8.8 1.8 1.8-.8 1.8-1.8 1.8M22 18H12v-2h10z"}],"calendar-schedule":[{"d":"m17.3 15.17 1.77 1.76-1.14 1.14-2.23-2.24V13h1.6z"},{"fillRule":"evenodd","d":"M16.5 9a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13m0 2a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9","clipRule":"evenodd"},{"d":"M8 3.5h8V2h2v1.5h3.5V8h-2V5.5h-15V8H9v2H4.5v4.5c0 1.47.01 1.98.13 2.37a3 3 0 0 0 2 2c.39.12.9.13 2.37.13v2c-1.32 0-2.2.01-2.95-.21a5 5 0 0 1-3.34-3.34c-.22-.74-.21-1.63-.21-2.95v-11H6V2h2z"}],"location-pin":[{"d":"M12 1.3a9.15 9.15 0 0 1 9.17 9.33c0 3.7-2.3 6.69-4.4 8.66a23 23 0 0 1-3.91 2.93l-.86.47q-.45-.23-.86-.48l-.97-.61c-.8-.54-1.87-1.33-2.94-2.33-2.1-1.98-4.4-4.96-4.4-8.64 0-5.3 4.1-9.33 9.17-9.33m0 2a7.15 7.15 0 0 0-7.17 7.33c0 2.85 1.8 5.33 3.77 7.18A21 21 0 0 0 12 20.4l.72-.46a21 21 0 0 0 2.68-2.11c1.97-1.84 3.77-4.33 3.77-7.2A7.16 7.16 0 0 0 12 3.3m0 3.4a3.9 3.9 0 1 1 0 7.8 3.9 3.9 0 0 1 0-7.8m0 2a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8"}],"flag":[{"d":"M3 2h18.61l-3.5 7 3.5 7H5v6H3zm2 12h13.38l-2.5-5 2.5-5H5z"}],"flag-fill":[{"d":"M21.61 2H3v20h2v-6h16.61l-3.5-7z"}],"globe-fill":[{"fillRule":"evenodd","d":"M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20m-.26 2a8 8 0 0 0-6.5 3.72l2.37 1.35.98 3.42v3.41l1.95 1.47 1.22-5.15 1.7-1.68L8.6 9.07l.49-2.44 1.95-.48zm3.68 4.1 1.46 2.92v2.93l2.32 1.55a8 8 0 0 0-1.02-8.58z","clipRule":"evenodd"}],"verified-premium":[{"d":"M16.74 9.43 10.5 16.2l-3.7-3.75 1.42-1.4 2.23 2.25 4.82-5.23z"},{"fillRule":"evenodd","d":"M12.32 1.76c1.3.1 2.4.83 3.16 1.84 1.35-.2 2.75.14 3.77 1.15l.21.23c.85 1 1.12 2.29.94 3.54A4.4 4.4 0 0 1 22.25 12l-.01.32c-.1 1.3-.83 2.4-1.84 3.16a4.4 4.4 0 0 1-.94 3.54l-.21.23a4.3 4.3 0 0 1-3.77 1.14 4.4 4.4 0 0 1-3.16 1.85l-.32.01a4.4 4.4 0 0 1-3.48-1.86A4.4 4.4 0 0 1 5 19.46l-.24-.21a4.4 4.4 0 0 1-1.15-3.77 4.4 4.4 0 0 1-1.84-3.16V12c0-1.44.75-2.66 1.85-3.48a4.3 4.3 0 0 1 1.14-3.77L5 4.54a4.4 4.4 0 0 1 3.53-.94A4.3 4.3 0 0 1 12 1.75zM12 3.75c-.81 0-1.62.5-2.13 1.45l-.39.71-.77-.23c-.97-.28-1.85-.11-2.43.38l-.11.1c-.58.58-.79 1.51-.48 2.54l.23.78-.71.39c-.95.5-1.46 1.32-1.46 2.13v.15c.07.76.57 1.5 1.46 1.98l.7.39-.22.78c-.3 1.03-.1 1.96.48 2.53l.1.1c.59.5 1.47.67 2.43.38l.78-.23.39.72c.5.94 1.32 1.45 2.13 1.45h.15c.76-.07 1.5-.57 1.99-1.45l.38-.72.78.23c1.03.3 1.96.1 2.54-.48l.1-.1c.5-.59.66-1.47.38-2.43l-.23-.78.7-.39c.95-.51 1.46-1.32 1.46-2.13v-.15c-.06-.76-.57-1.5-1.45-1.98l-.71-.4.23-.77c.28-.96.11-1.84-.38-2.42l-.1-.11c-.58-.58-1.51-.8-2.54-.49l-.78.24-.39-.72c-.48-.88-1.22-1.38-1.98-1.44z","clipRule":"evenodd"}],"lock-locked":[{"d":"M14.5 15h-5v-2h5z"},{"fillRule":"evenodd","d":"M12 1.5a5 5 0 0 1 5 5v.73A5 5 0 0 1 20.5 12v4.5a5 5 0 0 1-5 5h-7a5 5 0 0 1-5-4.74V12A5 5 0 0 1 7 7.23V6.5a5 5 0 0 1 5-5M8.5 9a3 3 0 0 0-3 3v4.65a3 3 0 0 0 3 2.85h7a3 3 0 0 0 3-3V12a3 3 0 0 0-3-3zM12 3.5a3 3 0 0 0-3 3V7h6v-.5a3 3 0 0 0-3-3","clipRule":"evenodd"}],"location-legacy":[{"d":"M12 7c-1.93 0-3.5 1.57-3.5 3.5S10.07 14 12 14s3.5-1.57 3.5-3.5S13.93 7 12 7zm0 5c-.827 0-1.5-.673-1.5-1.5S11.173 9 12 9s1.5.673 1.5 1.5S12.827 12 12 12zm0-10c-4.687 0-8.5 3.813-8.5 8.5 0 5.967 7.621 11.116 7.945 11.332l.555.37.555-.37c.324-.216 7.945-5.365 7.945-11.332C20.5 5.813 16.687 2 12 2zm0 17.77c-1.665-1.241-6.5-5.196-6.5-9.27C5.5 6.916 8.416 4 12 4s6.5 2.916 6.5 6.5c0 4.073-4.835 8.028-6.5 9.27z"}]};

  // X's verified badge (filled), same path as the post header badge on x.com.
  const VERIFIED_SVG = '<svg viewBox="0 0 22 22" aria-label="Verified account"><path d="M20.396 11c-.018-.646-.215-1.275-.57-1.816-.354-.54-.852-.972-1.438-1.246.223-.607.27-1.264.14-1.897-.131-.634-.437-1.218-.882-1.687-.47-.445-1.053-.75-1.687-.882-.633-.13-1.29-.083-1.897.14-.273-.587-.704-1.086-1.245-1.44S11.647 1.62 11 1.604c-.646.017-1.273.213-1.813.568s-.969.854-1.24 1.44c-.608-.223-1.267-.272-1.902-.14-.635.13-1.22.436-1.69.882-.445.47-.749 1.055-.878 1.688-.13.633-.08 1.29.144 1.896-.587.274-1.087.705-1.443 1.245-.356.54-.555 1.17-.574 1.817.02.647.218 1.276.574 1.817.356.54.856.972 1.443 1.245-.224.606-.274 1.263-.144 1.896.13.634.433 1.218.877 1.688.47.443 1.054.747 1.687.878.633.132 1.29.084 1.897-.136.274.586.705 1.084 1.246 1.439.54.354 1.17.551 1.816.569.647-.016 1.276-.213 1.817-.567s.972-.854 1.245-1.44c.604.239 1.266.296 1.903.164.636-.132 1.22-.447 1.68-.907.46-.46.776-1.044.908-1.681s.075-1.299-.165-1.903c.586-.274 1.084-.705 1.439-1.246.354-.54.551-1.17.569-1.816zM9.662 14.85l-3.429-3.428 1.293-1.302 2.072 2.072 4.4-4.794 1.347 1.246z"/></svg>';
  const BEARER = 'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
  const CDN = 'https://abs.twimg.com/responsive-web/client-web/';
  const TWEMOJI = 'https://abs-0.twimg.com/emoji/v2/svg/';

  // queryIds as of 2026-12-10, plus which chunk declares them (looked up again at runtime).
  const OPS = {
    GifSearch: { id: 'bKYBmwqIxMGZv04iU_lLWg', method: 'GET', chunk: 'bundle.GifSearch' },
    GifEnumerateCategory: { id: 'LtO2mAjgSf_RwA51ACMbkA', method: 'GET', chunk: 'bundle.GifSearch' },
    CreateTweet: { id: 'l4hk8uVGvR-a8kzQ4nOhPA', method: 'POST', chunk: 'main', features: ['premium_content_api_read_enabled', 'communities_web_enable_tweet_community_results_fetch', 'c9s_tweet_anatomy_moderator_badge_enabled', 'responsive_web_grok_analyze_button_fetch_trends_enabled', 'responsive_web_grok_analyze_post_followups_enabled', 'rweb_cashtags_composer_attachment_enabled', 'responsive_web_jetfuel_frame', 'rweb_sports_post_context_enabled', 'x_elections_post_context_enabled', 'responsive_web_grok_share_attachment_enabled', 'responsive_web_grok_annotations_enabled', 'responsive_web_edit_tweet_api_enabled', 'rweb_conversational_replies_downvote_enabled', 'graphql_is_translatable_rweb_tweet_is_translatable_enabled', 'view_counts_everywhere_api_enabled', 'longform_notetweets_consumption_enabled', 'responsive_web_twitter_article_tweet_consumption_enabled', 'content_disclosure_indicator_enabled', 'content_disclosure_ai_generated_indicator_enabled', 'responsive_web_grok_show_grok_translated_post', 'responsive_web_grok_analysis_button_from_backend', 'post_ctas_fetch_enabled', 'longform_notetweets_rich_text_read_enabled', 'longform_notetweets_inline_media_enabled', 'profile_label_improvements_pcf_label_in_post_enabled', 'responsive_web_profile_redirect_enabled', 'rweb_tipjar_consumption_enabled', 'verified_phone_label_enabled', 'responsive_web_nested_quote_preview_enabled', 'articles_preview_enabled', 'rweb_cashtags_enabled', 'responsive_web_grok_community_note_auto_translation_is_enabled', 'freedom_of_speech_not_reach_fetch_enabled', 'standardized_nudges_misinfo', 'tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled', 'responsive_web_grok_image_annotation_enabled', 'responsive_web_grok_imagine_annotation_enabled', 'responsive_web_made_on_x_label_enabled', 'responsive_web_graphql_timeline_navigation_enabled'] },
    CreateNoteTweet: { id: 'seOZkIS8AysCGfPo6yYPVA', method: 'POST', chunk: 'main' },
    CreateDraftTweet: { id: 'cH9HZWz_EW9gnswvA4ZRiQ', method: 'POST', chunk: '64155' },
    EditDraftTweet: { id: 'JIeXE-I6BZXHfxsgOkyHYQ', method: 'POST', chunk: '64155' },
    DeleteDraftTweet: { id: 'bkh9G3FGgTldS9iTKWWYYw', method: 'POST', chunk: '64155' },
    FetchDraftTweets: { id: 'L9RqKWmAWxK6vGtR3Qdsxw', method: 'GET', chunk: '64155' },
    CreateScheduledTweet: { id: 'LCVzRQGxOaGnOnYH01NQXg', method: 'POST', chunk: '64155' },
    FetchScheduledTweets: { id: 'H2elmT2R9DLhWoo0DZFNkA', method: 'GET', chunk: '64155' },
    DeleteScheduledTweet: { id: 'CTOVqej0JBXAZSwkp1US0g', method: 'POST', chunk: '64155' },
    Viewer: { id: 'TpQxQtWMTMnIAMPlMGMqNw', method: 'GET', chunk: 'main', features: ['subscriptions_upsells_api_enabled', 'profile_label_improvements_pcf_label_in_post_enabled', 'responsive_web_profile_redirect_enabled', 'rweb_tipjar_consumption_enabled', 'verified_phone_label_enabled', 'creator_subscriptions_tweet_preview_api_enabled', 'responsive_web_graphql_timeline_navigation_enabled'] },
  };

  const XWEB_API = 'https://api.x.com';
  const XWEB_PV_TWEET = {
    __relay_internal__pv__xclientsfeaturesappviewerisloggedinrelayprovider: true,
    __relay_internal__pv__replydownvoteenabledrelayprovider: false,
    __relay_internal__pv__xclientsfeaturestweetcomponentspostctapostctafetchenabledrelayprovider: false,
    __relay_internal__pv__xclientsfeaturestweetcomponentsgrokanalyzepostrelayprovider: true,
    __relay_internal__pv__xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider: true,
    __relay_internal__pv__xclientsfeaturestranslationnoteautotranslationenabledrelayprovider: true,
    __relay_internal__pv__brandpartnerlabelenabledrelayprovider: true,
    __relay_internal__pv__brandpartnerreviewenabledrelayprovider: false,
    __relay_internal__pv__xclientsfeaturestweetcomponentsmediavideochaptersfetchenabledrelayprovider: true,
    __relay_internal__pv__composerv2enabledrelayprovider: true,
    __relay_internal__pv__xclientsfeaturestweetliveeventpostcontextliveeventpostcontextenabledrelayprovider: true,
    __relay_internal__pv__xclientsfeaturestweetsportspostcontextenabledrelayprovider: true,
  };
  const XWEB_OPS = {
    CreateTweet: { xwebName: 'CreateTweet', id: 'Ib_iQykPoGrDr6-OjWYp4A', method: 'POST', pvs: XWEB_PV_TWEET },
    CreateNoteTweet: { xwebName: 'createTweetNoteTweetMutation', id: 'Kcy0RUYVd8U_3PFqS_6xQQ', method: 'POST', pvs: XWEB_PV_TWEET },
    Viewer: { xwebName: 'viewerQuery', id: 'sUuqkmiut_Gy0VhiipdyZw', method: 'GET', pvs: {} },
  };
  const isXWebShell = (html) => typeof html === 'string' && html.includes('/x-web/x-web/entry-client');

  // ---------------------------------------------------------------------------
  // Config / transport (overridable for tests via XClipComposer.configure)
  // ---------------------------------------------------------------------------
  const cfg = {
    fetch: (...a) => fetch(...a),
    origin: () => (typeof location !== 'undefined' && /x\.com$/.test(location.hostname) ? location.origin : 'https://x.com'),
    uploadHost: 'https://upload.x.com',
    capsHost: 'https://caps.x.com',
    sign: null, // async (method, path) => transaction id
    shellHtml: null, // async () => html of an x.com page (for queryIds, feature values, signer)
    viewer: null, // { id, screenName, name, avatar, premium }
    premium: undefined, // force Premium detection result
    geoEnabled: undefined, // force account geo_enabled
    pollMs: 1000,
    navigate: null, // (path, state) => void ; default pushes into X's own router
  };

  class XErr extends Error { constructor(m, status, body) { super(m); this.status = status; this.body = body; } }

  function cookie(name) {
    if (typeof document === 'undefined') return '';
    const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
    return m ? decodeURIComponent(m[1]) : '';
  }
  const lang = () => (typeof document !== 'undefined' && document.documentElement.lang) || 'en';

  let shellP = null;
  function shell() {
    if (!shellP) {
      shellP = (async () => {
        if (cfg.shellHtml) return String(await cfg.shellHtml());
        try {
          const r = await cfg.fetch(`${cfg.origin()}/home`, { credentials: 'include', cache: 'no-store', headers: { accept: 'text/html' } });
          if (r.ok) { const t = await r.text(); if (t.includes('twitter-site-verification')) return t; }
        } catch { /* fall back to the live document */ }
        return typeof document !== 'undefined' ? document.documentElement.outerHTML : '';
      })();
      shellP.catch(() => { shellP = null; });
    }
    return shellP;
  }

  let signerP = null;
  async function sign(method, path) {
    if (cfg.sign) return cfg.sign(method, path);
    const api = globalThis.XC_API?._internal;
    if (!api?.createSigner) return undefined;
    if (!signerP) {
      signerP = shell().then((html) => api.createSigner({ html, doc: new DOMParser().parseFromString(html, 'text/html') }));
      signerP.catch(() => { signerP = null; });
    }
    try { return await (await signerP)(method, path); } catch { return undefined; }
  }

  async function baseHeaders(method, path, json = true) {
    const h = {
      authorization: `Bearer ${BEARER}`,
      'x-twitter-active-user': 'yes',
      'x-twitter-client-language': lang(),
    };
    if (json) h['content-type'] = 'application/json';
    const tid = await sign(method, path);
    if (tid) h['x-client-transaction-id'] = tid;
    const csrf = cookie('ct0');
    if (csrf) { h['x-csrf-token'] = csrf; h['x-twitter-auth-type'] = 'OAuth2Session'; }
    return h;
  }

  function chunkUrlFromShell(html, chunk) {
    if (chunk === 'main') return (html.match(/https:\/\/abs\.twimg\.com\/responsive-web\/client-web\/main\.[0-9a-f]+\.js/) || [])[0];
    const api = globalThis.XC_API?._internal;
    if (api?.chunkUrls) return api.chunkUrls(html)[chunk];
    return null;
  }
  const opCache = new Map();
  async function resolveOp(name) {
    if (opCache.has(name)) return opCache.get(name);
    const known = OPS[name];
    let op = { ...known };
    try {
      const html = await shell();
      if (isXWebShell(html) && XWEB_OPS[name]) {
        op = { ...XWEB_OPS[name], xweb: true };
        opCache.set(name, op);
        return op;
      }
      const url = chunkUrlFromShell(html, known.chunk);
      if (url) {
        const src = await (await cfg.fetch(url)).text();
        const m = src.match(new RegExp(`queryId:"([\\w-]+)",operationName:"${name}",operationType:"(\\w+)"(?:,metadata:\\{featureSwitches:\\[([^\\]]*)\\])?`));
        if (m) {
          op.id = m[1];
          const feats = m[3] ? [...m[3].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [];
          if (feats.length) op.features = feats;
        }
      }
    } catch { /* keep known-good values */ }
    opCache.set(name, op);
    return op;
  }

  async function featureValues(names) {
    let html = '';
    try { html = await shell(); } catch { /* defaults */ }
    const out = {};
    for (const n of names) {
      let v;
      for (const m of html.matchAll(new RegExp(`"${n}":\\{"value":(true|false)`, 'g'))) v = m[1] === 'true';
      out[n] = v ?? false;
    }
    return out;
  }
  // X's composer: long posts when the account has the longPosts capability or the subscriptions_feature_1014 switch (cb28e6367c310.js: i||a?{max:25e3,warningAt:24920}:{max:280,warningAt:260}).
  // The switch sits in the signed-in x.com HTML next to the other feature switches; if it is absent fall back to the Viewer's Premium flag.
  async function canWriteLongPosts(viewer) {
    try {
      const html = await shell();
      let v;
      for (const m of html.matchAll(/"subscriptions_feature_1014":\{"value":(true|false)/g)) v = m[1] === 'true';
      if (v !== undefined) return v;
    } catch { /* fall through */ }
    return !!viewer?.premium;
  }
  async function numberFeature(name, dflt) {
    try {
      const html = await shell();
      let v;
      for (const m of html.matchAll(new RegExp(`"${name}":\\{"value":(\\d+)`, 'g'))) v = Number(m[1]);
      return v ?? dflt;
    } catch { return dflt; }
  }

  async function readJson(res) {
    const text = await res.text();
    try { return text ? JSON.parse(text) : null; } catch { return null; }
  }

  async function gql(name, variables, extra = {}) {
    const attempt = extra.attempt || 0;
    const op = await resolveOp(name);
    const isXWeb = !!op.xweb;
    const opName = isXWeb ? (op.xwebName || name) : name;
    const path = isXWeb ? `/graphql/${op.id}/${opName}` : `/i/api/graphql/${op.id}/${opName}`;
    const features = !isXWeb && op.features ? await featureValues(op.features) : null;
    let sendVars = variables;
    if (isXWeb) {
      sendVars = name === 'Viewer' ? {} : { ...variables, ...op.pvs };
      delete sendVars.dark_request;
      delete sendVars.disallowed_reply_options;
      if (extra.extraVars) Object.assign(sendVars, extra.extraVars);
    }
    let url = (isXWeb ? XWEB_API : cfg.origin()) + path;
    let body;
    if (op.method === 'GET') {
      const qs = new URLSearchParams({ variables: JSON.stringify(sendVars) });
      if (features) qs.set('features', JSON.stringify(features));
      if (!isXWeb && extra.fieldToggles) qs.set('fieldToggles', JSON.stringify(extra.fieldToggles));
      url += `?${qs.toString().replace(/\+/g, '%20')}`;
    } else {
      body = JSON.stringify({ variables: sendVars, ...(features ? { features } : {}), queryId: op.id });
    }
    const headers = await baseHeaders(op.method, path);
    const res = await cfg.fetch(url, { method: op.method, headers, body, credentials: 'include' });
    const json = await readJson(res);
    if (res.status === 422 && isXWeb && json?.errors?.length && attempt < 2) {
      const missingVars = json.errors
        .filter((e) => e?.path?.[0] === 'variable' && e?.path?.[1] && /must be defined/i.test(e.message || ''))
        .map((e) => e.path[1]);
      if (missingVars.length) {
        const extraVars = { ...extra.extraVars };
        for (const v of missingVars) extraVars[v] = XWEB_PV_TWEET[v] ?? false;
        return gql(name, variables, { ...extra, attempt: attempt + 1, extraVars });
      }
    }
    if (!res.ok && !json?.data) {
      const msg = json?.errors?.map((e) => e.message).join('; ');
      throw new XErr(msg || `X returned HTTP ${res.status} for ${name}.`, res.status, json);
    }
    if (json?.errors?.length && !json.data) throw new XErr(json.errors.map((e) => e.message).join('; '), res.status, json);
    return json?.data || {};
  }

  async function rest(method, path, { query, form, json } = {}) {
    const qs = query ? `?${new URLSearchParams(query)}` : '';
    let url = `${cfg.origin()}/i/api${path}${qs}`;
    const headers = await baseHeaders(method, `/i/api${path}`, !!json);
    let body;
    if (form) { headers['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); }
    if (json) body = JSON.stringify(json);
    let res = await cfg.fetch(url, { method, headers, body, credentials: 'include' });
    let out = await readJson(res);
    if ((res.status === 404 || res.status === 405) && typeof location !== 'undefined' && /x\.com$/.test(location.hostname)) {
      try {
        const h2 = await baseHeaders(method, path, !!json);
        if (form) h2['content-type'] = 'application/x-www-form-urlencoded';
        const r2 = await cfg.fetch(`${XWEB_API}${path}${qs}`, { method, headers: h2, body, credentials: 'include' });
        const o2 = await readJson(r2);
        if (r2.ok) return o2;
      } catch { /* fall through to original error */ }
    }
    // Live x-web: some v1.1 REST routes on x.com/i/api answer 404 (or an HTML page). For the
    // location search, retry once on https://api.x.com before giving up.
    const placesNotJson = res.ok && path === '/1.1/geo/places.json' && !(out && Array.isArray(out.places));
    if ((!res.ok || placesNotJson) && path === '/1.1/geo/places.json' && typeof location !== 'undefined' && /x\.com$/.test(location.hostname)
        && res.status !== 404 && res.status !== 405 && res.status !== 401 && res.status !== 403 && res.status !== 429) {
      try {
        const h3 = await baseHeaders(method, path, !!json);
        const r3 = await cfg.fetch(`${XWEB_API}${path}${qs}`, { method, headers: h3, body, credentials: 'include' });
        const o3 = await readJson(r3);
        if (r3.ok) return o3;
      } catch { /* fall through to original error */ }
    }
    if (!res.ok) throw new XErr(out?.errors?.[0]?.message || `Request failed (HTTP ${res.status}).`, res.status, out);
    return out;
  }

  // ---------------------------------------------------------------------------
  // X API calls used by the composer (all shapes copied from X's web client)
  // ---------------------------------------------------------------------------
  function mapGifItem(e) {
    const img = (x) => (x && x.still_image_url != null ? { url: x.url, still: x.still_image_url, width: x.width, height: x.height } : null);
    const full = img(e.full_image);
    const thumbs = (e.thumbnail_images || []).map(img).filter(Boolean);
    if (!full || !thumbs.length) return null;
    const prefix = `${e.provider?.id}_`;
    return {
      id: e.id,
      altText: e.alt_text || '',
      foundMediaOrigin: { id: String(e.id).startsWith(prefix) ? String(e.id).slice(prefix.length) : e.id, provider: e.provider?.id },
      original: full,
      preview: img(e.preview_image) || full,
      thumbs,
      provider: { name: e.provider?.id, displayName: e.provider?.display_name },
    };
  }
  function mapGifSlice(s) {
    return { cursor: s?.slice_info?.next_cursor || null, items: (s?.items || []).map(mapGifItem).filter(Boolean).filter((g) => g.original.width > 0 && g.original.height > 0) };
  }
  const api = {
    // Native picker opens on the "trending" category (GifEnumerateCategory), searches with GifSearch.
    gifCategory: (category = 'trending', cursor) => gql('GifEnumerateCategory', { category, ...(cursor ? { cursor } : {}) }).then((d) => mapGifSlice(d.gif_enumerate_category_slice)),
    gifSearch: (query, cursor) => gql('GifSearch', { query, ...(cursor ? { cursor } : {}) }).then((d) => mapGifSlice(d.gif_search_slice)),

    async uploadCommand(command, params, method = 'POST', body) {
      const path = '/i/media/upload.json';
      const url = `${cfg.uploadHost}${path}?${new URLSearchParams({ command, ...params })}`;
      const headers = await baseHeaders(method, path, false);
      const res = await cfg.fetch(url, { method, headers, body, credentials: 'include' });
      const json = await readJson(res);
      if (!res.ok && res.status !== 204) throw new XErr(json?.errors?.[0]?.message || json?.error || `Media ${command} failed (HTTP ${res.status}).`, res.status, json);
      return json || {};
    },
    async waitForProcessing(mediaId, info, onProgress) {
      let pi = info;
      let guard = 0;
      while (pi && pi.state !== 'succeeded') {
        if (pi.state === 'failed') throw new XErr(pi.error?.message || 'X couldn’t process this media.');
        if (onProgress && pi.progress_percent != null) onProgress(pi.progress_percent / 100);
        await new Promise((r) => setTimeout(r, Math.max(cfg.pollMs * (pi.check_after_secs || 1), 50)));
        const st = await api.uploadCommand('STATUS', { media_id: mediaId }, 'GET');
        pi = st.processing_info;
        if (++guard > 120) throw new XErr('Media processing timed out.');
      }
    },
    // Found-media GIFs (from the GIF picker): X's own flow is INIT with source_url, no APPEND.
    async attachFoundGif(gif) {
      const srcUrl = gif?.mp4Url || gif?.original?.url || gif?.url || '';
      if (isVideoMediaUrl(srcUrl)) {
        try {
          const resp = await fetch(srcUrl);
          if (resp.ok) {
            const blob = await resp.blob();
            const file = new File([blob], 'saved-gif.mp4', { type: blob.type || 'video/mp4' });
            return await api.uploadFile(file);
          }
        } catch { /* fall through to source_url INIT */ }
      }
      const init = await api.uploadCommand('INIT', { media_type: 'image/gif', media_category: 'tweet_gif', source_url: gif.original.url });
      const mediaId = init.media_id_string;
      if (!mediaId) throw new XErr('X didn’t return a media id for this GIF.');
      await api.waitForProcessing(mediaId, init.processing_info || { state: 'pending', check_after_secs: 1 });
      // X records where the GIF came from (shows "via GIPHY/Tenor") with media metadata.
      try { await rest('POST', '/1.1/media/metadata/create.json', { json: { media_id: mediaId, found_media_origin: gif.foundMediaOrigin } }); } catch { /* non-fatal, same as x.com */ }
      return mediaId;
    },
    // Files from the Media button: INIT / APPEND (5 MB segments) / FINALIZE / STATUS.
    async uploadFile(file, onProgress) {
      const type = file.type || 'application/octet-stream';
      const category = type === 'image/gif' ? 'tweet_gif' : type.startsWith('video/') ? 'tweet_video' : 'tweet_image';
      const init = await api.uploadCommand('INIT', { total_bytes: String(file.size), media_type: type, media_category: category });
      const mediaId = init.media_id_string;
      const SEG = 5 * 1024 * 1024;
      for (let i = 0, off = 0; off < file.size || (i === 0 && file.size === 0); i++, off += SEG) {
        const fd = new FormData();
        fd.append('media', file.slice(off, off + SEG));
        await api.uploadCommand('APPEND', { media_id: mediaId, segment_index: String(i) }, 'POST', fd);
        if (onProgress) onProgress(Math.min(1, (off + SEG) / Math.max(file.size, 1)) * 0.9);
        if (file.size === 0) break;
      }
      const fin = await api.uploadCommand('FINALIZE', { media_id: mediaId, ...(category !== 'tweet_image' ? { allow_async: 'true' } : {}) });
      await api.waitForProcessing(mediaId, fin.processing_info, onProgress);
      if (onProgress) onProgress(1);
      return mediaId;
    },
    // Poll card: X creates a card on caps.x.com first, then sends card_uri with CreateTweet.
    async createPollCard(choices, durationMinutes) {
      const names = { 2: 'poll2choice_text_only', 3: 'poll3choice_text_only', 4: 'poll4choice_text_only' };
      if (!(choices.length >= 2 && choices.length <= 4)) throw new XErr('2 to 4 choices are required for a poll');
      const data = { 'twitter:card': names[choices.length], 'twitter:api:api:endpoint': '1', 'twitter:long:duration_minutes': durationMinutes };
      choices.forEach((c, i) => { data[`twitter:string:choice${i + 1}_label`] = c; });
      const path = '/v2/cards/create.json';
      const headers = await baseHeaders('POST', path, false);
      headers['content-type'] = 'application/x-www-form-urlencoded';
      const res = await cfg.fetch(`${cfg.capsHost}${path}`, { method: 'POST', headers, credentials: 'include', body: new URLSearchParams({ card_data: JSON.stringify(data) }).toString() });
      const json = await readJson(res);
      if (!res.ok || !json?.card_uri) throw new XErr(json?.errors?.[0]?.message || `Poll creation failed (HTTP ${res.status}).`, res.status, json);
      return json.card_uri;
    },
    // CreateTweet variables exactly as x.com builds them (legacy composer, main.js).
    buildCreateTweetVariables(p) {
      const v = {
        tweet_text: p.text,
        dark_request: false,
        ...(p.cardUri ? { card_uri: p.cardUri } : {}),
        ...(p.attachmentUrl ? { attachment_url: p.attachmentUrl } : {}),
        ...(p.replyTo ? { reply: { in_reply_to_tweet_id: String(p.replyTo), exclude_reply_user_ids: p.excludeReplyUserIds || [] } } : {}),
        ...(p.geo ? { geo: p.geo } : {}),
        media: { media_entities: (p.mediaIds || []).map((id) => ({ media_id: String(id), tagged_users: [] })), possibly_sensitive: false },
        semantic_annotation_ids: [],
        ...(p.conversationControl ? { conversation_control: { mode: p.conversationControl } } : {}),
        ...(disclosureObject(p.disclosure) ? { content_disclosure: disclosureObject(p.disclosure) } : {}),
        disallowed_reply_options: null,
      };
      return v;
    },
    async createTweet(p) {
      const variables = api.buildCreateTweetVariables(p);
      const name = p.noteTweet ? 'CreateNoteTweet' : 'CreateTweet';
      const data = await gql(name, variables);
      const r = data.create_tweet?.tweet_results?.result || data.notetweet_create?.tweet_results?.result || null;
      if (!r) throw new XErr('X didn’t accept the post.');
      return r;
    },
    // Drafts / scheduled use post_tweet_request (field names as in X's ComposeScheduling bundle).
    postTweetRequest(p) {
      const disc = disclosureObject(p.disclosure);
      return {
        status: p.text,
        exclude_reply_user_ids: [],
        media_ids: (p.mediaIds || []).map(String),
        auto_populate_reply_metadata: !!p.replyTo,
        ...(p.replyTo ? { in_reply_to_status_id: String(p.replyTo) } : {}),
        ...(p.attachmentUrl ? { attachment_url: p.attachmentUrl } : {}),
        ...(disc ? { content_disclosure_options: disc } : {}),
      };
    },
    createDraft: (p) => gql('CreateDraftTweet', { post_tweet_request: api.postTweetRequest(p) }).then((d) => d.tweet?.rest_id),
    deleteDraft: (id) => gql('DeleteDraftTweet', { draft_tweet_id: id }),
    fetchDrafts: () => gql('FetchDraftTweets', { ascending: false }).then((d) => d.viewer?.draft_list?.response_data || []),
    schedule: (p, date) => gql('CreateScheduledTweet', { post_tweet_request: api.postTweetRequest(p), execute_at: Math.floor(date.getTime() / 1000) }).then((d) => d.tweet?.rest_id),
    fetchScheduled: () => gql('FetchScheduledTweets', { ascending: true }).then((d) => d.viewer?.scheduled_tweet_list || []),
    // Location: the Location button is enabled only when the account's geo_enabled setting is on
    // (x.com: Settings > Privacy and safety > Location information > "Add location information to your posts").
    cachedViewer: null,
    cachedGeoEnabled: undefined,
    async geoEnabled() {
      if (cfg.geoEnabled !== undefined) return !!cfg.geoEnabled;
      if (api.cachedGeoEnabled === true) return true;
      try {
        const s = await rest('GET', '/1.1/account/settings.json', { query: { include_ext_sharing_audiospaces_listening_data_with_followers: 'true', include_mention_filter: 'true', include_nsfw_user_flag: 'true', include_nsfw_admin_flag: 'true', include_ranked_timeline: 'true', include_alt_text_compose: 'true', ext: 'ssoConnections', include_country_code: 'true', include_ext_dm_nsfw_media_filter: 'true' } });
        if (s && typeof s.geo_enabled === 'boolean') {
          api.cachedGeoEnabled = s.geo_enabled;
          return s.geo_enabled;
        }
      } catch { /* settings unavailable (live x-web answers 404): fall through */ }
      // Live x.com (x-web) no longer serves /1.1/account/settings.json, and X's own "Add location"
      // pin is enabled there, so only an explicit geo_enabled: false disables the Location button.
      return true;
    },
    searchPlaces: (q) => rest('GET', '/1.1/geo/places.json', { query: { query_type: 'tweet_compose_location', ...(typeof q === 'string' ? { search_term: q } : { count: '50', hacc: String(q.accuracy), lat: String(q.latitude), long: String(q.longitude) }) } }),
    async viewer() {
      if (cfg.viewer) { api.cachedViewer = cfg.viewer; return cfg.viewer; }
      if (api.cachedViewer?.avatar) return api.cachedViewer;
      let v = { id: '', screenName: '', name: '', avatar: '', premium: false };
      try {
        const d = await gql('Viewer', { withCommunitiesMemberships: true }, { fieldToggles: { withAuxiliaryUserLabels: false, isDelegate: false } });
        const u = d.viewer_v2?.user_results?.result || d.viewer?.user_results?.result || d.user_result?.result || {};
        v = {
          id: u.rest_id || u.legacy?.id_str || '',
          screenName: u.core?.screen_name || u.legacy?.screen_name || '',
          name: u.core?.name || u.legacy?.name || '',
          avatar: u.avatar?.image_url || u.legacy?.profile_image_url_https || '',
          premium: !!(u.is_blue_verified || u.verification?.is_blue_verified || u.legacy?.is_blue_verified),
        };
      } catch { /* fallback to DOM avatar below */ }
      if (!v.avatar && typeof document !== 'undefined') {
        const domImg = document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"] img[src*="profile_images"]')
          || document.querySelector('header [data-testid^="UserAvatar-Container"] img[src*="profile_images"]');
        if (domImg?.src) v.avatar = domImg.src;
      }
      if (v.id || v.avatar || v.screenName) api.cachedViewer = v;
      return v;
    },
  };

  const RTL_STRONG = /[\u0590-\u08FF\uFB1D-\uFB4F\uFB50-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
  const LTR_STRONG = /[A-Za-z\u00C0-\u02AF\u0370-\u058F\u0900-\u1FFF\u2C00-\uD7FF\uF900-\uFAFF]/u;
  function firstStrongDir(text) {
    const sample = text.length > 128 ? text.slice(0, 128) : text;
    for (const ch of sample) {
      if (RTL_STRONG.test(ch)) return 'rtl';
      if (LTR_STRONG.test(ch)) return 'ltr';
    }
    return 'ltr';
  }

  function disclosureObject(d) {
    if (!d || (!d.paid && !d.ai)) return null;
    return {
      ...(d.paid ? { advertising_disclosure: { is_paid_promotion: true } } : {}),
      ...(d.ai ? { ai_generated_disclosure: { has_ai_generated_media: true, ai_generated_detection_source: 'UserDeclared' } } : {}),
    };
  }

  // Height (0..2 radius units) of the bottom segment of a circle whose area is `frac` of the circle's area.
  let fillSeq = 0;
  function fillHeightForArea(frac) {
    const target = Math.max(0, Math.min(1, frac)) * Math.PI;
    const seg = (hh) => { const d = 1 - hh; return Math.acos(Math.max(-1, Math.min(1, d))) - d * Math.sqrt(Math.max(0, 1 - d * d)); };
    let lo = 0, hi = 2;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (seg(mid) < target) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }

  // ---------------------------------------------------------------------------
  // twitter-text v3 weighting (the config X ships: 280 / URLs 23 / emoji 2 / CJK 2)
  // ---------------------------------------------------------------------------
  const TT = { max: 280, scale: 100, defaultWeight: 200, url: 23, ranges: [[0, 4351, 100], [8192, 8205, 100], [8208, 8223, 100], [8242, 8247, 100]] };
  const TLD = 'com|net|org|io|co|ca|me|ly|gg|tv|app|dev|ai|us|uk|de|fr|jp|info|biz|xyz|news|edu|gov|be|to|so|sh|live|link|site|online|store|tech|blog|art|club|fm|im|it|es|nl|ru|br|in|au|eu|ch|se|no|fi|dk|pl|cz|at|ie|nz|kr|cn|tw|hk|mx|ar|cl|gl|page|social|world|today|top|vip|shop|media|studio|games|xxx';
  const URL_RE = new RegExp(`(?:https?:\\/\\/[^\\s<>"]+|(?<![@\\w.])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:${TLD})(?![a-z0-9-])(?:[\\/?#][^\\s<>"]*)?)`, 'gi');
  const EMOJI_RE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|[#*0-9]\uFE0F?\u20E3/u;
  const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('en', { granularity: 'grapheme' }) : null;
  function graphemes(s) { return seg ? [...seg.segment(s)].map((x) => ({ s: x.segment, i: x.index })) : Array.from(s).reduce((a, c) => { const i = a.length ? a[a.length - 1].i + a[a.length - 1].s.length : 0; a.push({ s: c, i }); return a; }, []); }
  function cpWeight(cp) { for (const [a, b, w] of TT.ranges) if (cp >= a && cp <= b) return w; return TT.defaultWeight; }
  // Fast path: printable ASCII without '.', '@' or ':' can't contain a URL, and every char weighs 1.
  const PLAIN_ASCII = /^[\x20-\x7e\n\r\t]*$/;
  function weigh(text, max = TT.max) {
    const rawLen = text.length;
    if (rawLen > Math.max(max + 5000, 30000)) {
      return { weightedLength: rawLen, validRangeEnd: Math.min(rawLen, max) - 1, valid: false };
    }
    if (!/[.@:]/.test(text) && PLAIN_ASCII.test(text)) {
      return { weightedLength: rawLen, validRangeEnd: Math.min(rawLen, max) - 1, valid: rawLen > 0 && rawLen <= max };
    }
    const urls = [];
    URL_RE.lastIndex = 0;
    for (let m; (m = URL_RE.exec(text));) {
      let u = m[0].replace(/[.,!?:;)\]'"]+$/, '');
      urls.push([m.index, m.index + u.length]);
    }
    if (!urls.length && PLAIN_ASCII.test(text)) {
      const n = text.length;
      return { weightedLength: n, validRangeEnd: Math.min(n, max) - 1, valid: n > 0 && n <= max };
    }
    let w = 0; let valid = -1; let ui = 0;
    const limit = max * TT.scale;
    for (const g of graphemes(text)) {
      while (ui < urls.length && urls[ui][1] <= g.i) ui++;
      const u = urls[ui];
      if (u && g.i >= u[0] && g.i < u[1]) {
        if (g.i === u[0]) { w += TT.url * TT.scale; if (w <= limit) valid = u[1] - 1; }
        else if (w <= limit) valid = Math.max(valid, g.i + g.s.length - 1);
        continue;
      }
      if (EMOJI_RE.test(g.s)) w += TT.defaultWeight;
      else for (const ch of g.s) w += cpWeight(ch.codePointAt(0));
      if (w <= limit) valid = g.i + g.s.length - 1;
    }
    return { weightedLength: w / TT.scale, validRangeEnd: valid, valid: w > 0 && w <= limit };
  }

  // ---------------------------------------------------------------------------
  // DOM helpers
  // ---------------------------------------------------------------------------
  function h(tag, attrs, kids) {
    const n = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of [].concat(kids || [])) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c)));
    return n;
  }
  function icon(name) {
    const paths = ICONS[name] || [];
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths.map((p) => `<path${p.fillRule ? ` fill-rule="${p.fillRule}"` : ''}${p.clipRule ? ` clip-rule="${p.clipRule}"` : ''} d="${p.d}"/>`).join('')}</svg>`;
  }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const twemojiUrlCache = new Map();
  function twemojiUrl(e) {
    let u = twemojiUrlCache.get(e);
    if (u) return u;
    const cps = Array.from(e).map((c) => c.codePointAt(0).toString(16));
    const out = e.includes('\u200d') ? cps : cps.filter((c) => c !== 'fe0f');
    u = TWEMOJI + out.join('-') + '.svg';
    twemojiUrlCache.set(e, u);
    return u;
  }
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
  };
  function stop(e) { e.stopPropagation(); }
  function relTime(created) {
    if (typeof created === 'string' && !/\d{4}|T\d|^\d+$/.test(created)) return created; // already formatted ("Oct 20", "3h")
    const d = new Date(created);
    if (Number.isNaN(+d)) return '';
    const s = Math.max(0, (Date.now() - d) / 1000);
    if (s < 60) return `${Math.floor(s)}s`;
    if (s < 3600) return `${Math.floor(s / 60)}m`;
    if (s < 86400) return `${Math.floor(s / 3600)}h`;
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return d.toLocaleDateString('en-US', sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function toast(container, msg, err) {
    const t = h('div', { class: `xcc xcc-toast${err ? ' xcc-err' : ''}`, text: msg, role: 'status' });
    (container || document.body).append(t);
    setTimeout(() => t.remove(), 3500);
  }
  // Open one of X's own routes (premium sign-up modal, profiles, settings) in X's router.
  function navigateNative(path, state) {
    if (cfg.navigate) return cfg.navigate(path, state);
    try {
      history.pushState({ key: Math.random().toString(36).slice(2, 8), state: state || undefined }, '', path);
      window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    } catch { location.assign(path); }
  }

  // ---------------------------------------------------------------------------
  // Emoji picker (X's data: categories, order, names, keywords, skin tones)
  // ---------------------------------------------------------------------------
  const CAT_ORDER = ['people', 'nature', 'food', 'travel', 'activity', 'objects', 'symbols', 'flags'];
  const CAT_NAMES = {
    people: 'Smileys & People',
    nature: 'Animals & Nature',
    food: 'Food & Drink',
    travel: 'Travel & Places',
    activity: 'Activities',
    objects: 'Objects',
    symbols: 'Symbols',
    flags: 'Flags',
  };
  const CAT_ICONS = { people: '😀', nature: '🐶', food: '🍔', travel: '✈️', activity: '⚽', objects: '💡', symbols: '❤️', flags: '🏳️' };
  const SKINS = [
    { id: 'none', code: '', color: '#FFDC5D', name: 'Default' },
    { id: 'light', code: '\u{1F3FB}', color: '#F7DECE', name: 'Light' },
    { id: 'medium-light', code: '\u{1F3FC}', color: '#F3D2A2', name: 'Medium-light' },
    { id: 'medium', code: '\u{1F3FD}', color: '#D5AB88', name: 'Medium' },
    { id: 'medium-dark', code: '\u{1F3FE}', color: '#AF7E57', name: 'Medium-dark' },
    { id: 'dark', code: '\u{1F3FF}', color: '#7C533E', name: 'Dark' },
  ];
  const RECENT_KEY = 'xclip.composer.emoji.recent';
  const SKIN_KEY = 'xclip.composer.emoji.skin';
  const RECENT_MAX = 36;

  function emojiData() { return globalThis.XClipEmojiData || { categories: [], emojis: {} }; }
  function withSkin(e, skin) {
    const d = emojiData().emojis[e];
    if (!skin || skin === 'none' || !d?.s) return e;
    const s = SKINS.find((x) => x.id === skin);
    return d.s.find((v) => v.includes(s.code)) || e;
  }

  let emojiSearchIndex = null;
  let emojiIndexSource = null;
  function getEmojiSearchIndex(data, orderedCats) {
    if (emojiSearchIndex && emojiIndexSource === data) return emojiSearchIndex;
    const idx = [];
    for (const c of orderedCats) {
      for (const e of c.emojis) {
        const d = data.emojis[e];
        if (!d) continue;
        idx.push({ e, hay: (d.n + ' ' + (d.k ? d.k.join(' ') : '')).toLowerCase() });
      }
    }
    emojiSearchIndex = idx;
    emojiIndexSource = data;
    return idx;
  }

  let emojiDomCache = null;
  function createEmojiCache(data, skin) {
    const orderedCats = CAT_ORDER.map((id) => data.categories.find((c) => c.id === id)).filter(Boolean);
    for (const c of data.categories) { if (!orderedCats.includes(c)) orderedCats.push(c); }

    const root = h('div', { class: 'xcc xcc-emoji', role: 'dialog', 'aria-label': 'Emoji picker' });
    const arrow = h('div', { class: 'xcc-emoji-arrow' });
    const tabs = h('div', { class: 'xcc-emoji-tabs', role: 'tablist' });
    const input = h('input', { type: 'text', placeholder: 'Search all emoji', 'aria-label': 'Search all emoji', autocomplete: 'off' });
    const search = h('div', { class: 'xcc-search', html: icon('search') }, [input]);
    const scroll = h('div', { class: 'xcc-emoji-scroll' });
    const skinsEl = h('div', { class: 'xcc-skins', role: 'radiogroup', 'aria-label': 'Choose your default skin tone' });
    root.append(arrow, tabs, h('div', { class: 'xcc-emoji-search' }, [search]), scroll, h('div', { class: 'xcc-emoji-foot' }, [skinsEl]));

    // Single delegated error handler for all emoji <img> elements (instead of 1,800+ per-img listeners)
    scroll.addEventListener('error', (ev) => {
      const img = ev.target;
      if (img && img.tagName === 'IMG' && img.parentNode) {
        img.replaceWith(document.createTextNode(img.alt || ''));
      }
    }, true);

    const cache = {
      data,
      skin,
      orderedCats,
      root,
      tabs,
      input,
      scroll,
      skinsEl,
      sections: {},
      grids: {},
      hydratedCounts: {},
      recentSec: null,
      searchSec: null,
      lastRecentJson: null,
      activeTab: 'search',
      hydrateRaf: 0,
      onPick: null,
      onClose: null,
      anchor: null,
      layer: null,
    };

    function makeEmojiBtn(e, curSkin) {
      const shown = withSkin(e, curSkin);
      const img = h('img', { alt: shown, src: twemojiUrl(shown), draggable: 'false', loading: 'lazy', decoding: 'async' });
      return h('button', { class: 'xcc-emoji-btn', type: 'button', 'aria-label': data.emojis[e]?.n || e, 'data-emoji': e }, [img]);
    }
    cache.makeEmojiBtn = makeEmojiBtn;

    function setActive(id) {
      cache.activeTab = id;
      for (const t of tabs.children) t.classList.toggle('xcc-on', t.dataset.cat === id);
    }
    cache.setActive = setActive;

    // Create section shells for all categories immediately (lightweight: 8 nodes)
    for (const c of orderedCats) {
      const name = CAT_NAMES[c.id] || c.name;
      const grid = h('div', { class: 'xcc-emoji-grid' });
      const sec = h('section', { class: 'xcc-emoji-sec', 'data-cat': c.id, 'aria-label': name }, [
        h('div', { class: 'xcc-emoji-sec-head' }, [h('h3', { text: name })]),
        grid,
      ]);
      cache.sections[c.id] = sec;
      cache.grids[c.id] = grid;
      cache.hydratedCounts[c.id] = 0;
      scroll.append(sec);
    }

    function hydrateCatChunk(cat, maxCount) {
      const done = cache.hydratedCounts[cat.id] || 0;
      if (done >= cat.emojis.length) return true;
      const end = maxCount == null ? cat.emojis.length : Math.min(cat.emojis.length, done + maxCount);
      const frag = document.createDocumentFragment();
      for (let i = done; i < end; i++) frag.append(makeEmojiBtn(cat.emojis[i], cache.skin));
      cache.grids[cat.id].append(frag);
      cache.hydratedCounts[cat.id] = end;
      return end >= cat.emojis.length;
    }

    // Hydrate first visible chunk of Smileys & People synchronously (~64 emojis fills 410px viewport)
    if (orderedCats[0]) hydrateCatChunk(orderedCats[0], 64);

    function scheduleHydration() {
      if (cache.hydrateRaf) return;
      const step = () => {
        cache.hydrateRaf = 0;
        for (const c of orderedCats) {
          if ((cache.hydratedCounts[c.id] || 0) < c.emojis.length) {
            hydrateCatChunk(c, 120);
            cache.hydrateRaf = requestAnimationFrame(step);
            return;
          }
        }
      };
      cache.hydrateRaf = requestAnimationFrame(step);
    }
    cache.scheduleHydration = scheduleHydration;

    function hydrateUpTo(catId) {
      for (const c of orderedCats) {
        hydrateCatChunk(c, null);
        if (c.id === catId) break;
      }
    }
    cache.hydrateUpTo = hydrateUpTo;

    function syncRecent(force = false) {
      const recent = store.get(RECENT_KEY, []);
      const key = JSON.stringify(recent) + '|' + cache.skin;
      if (!force && key === cache.lastRecentJson) return;
      cache.lastRecentJson = key;
      if (cache.recentSec) { cache.recentSec.remove(); cache.recentSec = null; delete cache.sections.recent; }
      if (!recent.length) return;
      const grid = h('div', { class: 'xcc-emoji-grid' }, recent.map((e) => makeEmojiBtn(e, cache.skin)));
      const sec = h('section', { class: 'xcc-emoji-sec', 'data-cat': 'recent', 'aria-label': 'Frequently Used' }, [
        h('div', { class: 'xcc-emoji-sec-head' }, [
          h('h3', { text: 'Frequently Used' }),
          h('button', { type: 'button', text: 'Clear all', onclick: () => { store.set(RECENT_KEY, []); syncRecent(true); } }),
        ]),
        grid,
      ]);
      cache.recentSec = sec;
      cache.sections.recent = sec;
      if (cache.searchSec) sec.hidden = true;
      scroll.insertBefore(sec, scroll.firstChild);
    }
    cache.syncRecent = syncRecent;

    function exitSearch() {
      if (cache.searchSec) { cache.searchSec.remove(); cache.searchSec = null; }
      if (cache.recentSec) cache.recentSec.hidden = false;
      for (const c of orderedCats) cache.sections[c.id].hidden = false;
    }
    cache.exitSearch = exitSearch;

    function applySkin(newSkin) {
      if (cache.skin === newSkin) return;
      cache.skin = newSkin;
      store.set(SKIN_KEY, newSkin);
      const btns = scroll.querySelectorAll('.xcc-emoji-btn');
      for (const b of btns) {
        const base = b.dataset.emoji;
        if (!data.emojis[base]?.s) continue;
        const shown = withSkin(base, newSkin);
        const img = b.querySelector('img');
        if (img) { img.alt = shown; img.src = twemojiUrl(shown); }
        else b.textContent = shown;
      }
      cache.lastRecentJson = null;
      syncRecent(true);
    }

    function renderSkins(open) {
      skinsEl?.replaceChildren();
      if (!open) {
        const hand = withSkin('✋', cache.skin);
        const handImg = h('img', { alt: hand, src: twemojiUrl(hand), draggable: 'false' });
        handImg.addEventListener('error', () => { handImg.replaceWith(document.createTextNode(hand)); }, { once: true });
        skinsEl.append(h('button', {
          class: 'xcc-skin-trigger',
          type: 'button',
          'aria-label': 'Skin tone',
          onclick: () => renderSkins(true),
        }, [handImg, h('span', { text: 'Skin tone' })]));
        return;
      }
      for (const s of SKINS) {
        skinsEl.append(h('button', {
          class: 'xcc-skin' + (s.id === cache.skin ? ' xcc-cur' : ''),
          type: 'button',
          role: 'radio',
          'aria-checked': String(s.id === cache.skin),
          'aria-label': s.name,
          style: 'background:' + s.color,
          html: s.id === cache.skin ? icon('check') : '',
          onclick: () => {
            applySkin(s.id);
            renderSkins(false);
          },
        }));
      }
    }
    cache.renderSkins = renderSkins;

    const searchTab = h('button', {
      class: 'xcc-emoji-tab xcc-emoji-tab-search',
      type: 'button',
      role: 'tab',
      'aria-label': 'Search all emoji',
      'data-cat': 'search',
      html: icon('search'),
      onclick: () => { setActive('search'); scroll.scrollTop = 0; input.focus({ preventScroll: true }); },
    });
    tabs.append(searchTab);
    for (const c of orderedCats) {
      const name = CAT_NAMES[c.id] || c.name;
      const ic = CAT_ICONS[c.id] || '😀';
      const img = h('img', { alt: ic, src: twemojiUrl(ic), draggable: 'false' });
      img.addEventListener('error', () => { img.replaceWith(document.createTextNode(ic)); }, { once: true });
      const t = h('button', {
        class: 'xcc-emoji-tab',
        type: 'button',
        role: 'tab',
        'aria-label': name,
        'data-cat': c.id,
        onclick: () => {
          if (input.value) { input.value = ''; exitSearch(); }
          hydrateUpTo(c.id);
          const s = cache.sections[c.id];
          if (s) scroll.scrollTop = s.offsetTop;
          setActive(c.id);
        },
      }, [img]);
      tabs.append(t);
    }
    setActive('search');
    renderSkins(false);
    syncRecent(true);

    scroll.addEventListener('click', (e) => {
      const b = e.target.closest?.('.xcc-emoji-btn');
      if (!b) return;
      const base = b.dataset.emoji;
      const shown = withSkin(base, cache.skin);
      const recent = [base, ...store.get(RECENT_KEY, []).filter((x) => x !== base)].slice(0, RECENT_MAX);
      store.set(RECENT_KEY, recent);
      cache.onPick?.(shown);
      if (!input.value.trim()) syncRecent(true);
    });

    scroll.addEventListener('scroll', () => {
      if (input.value.trim()) return;
      if (scroll.scrollTop < 12) { setActive('search'); return; }
      let cur = orderedCats[0]?.id || 'people';
      for (const sec of scroll.children) {
        if (sec.hidden || sec.dataset.cat === 'recent' || sec.dataset.cat === 'search') continue;
        if (sec.offsetTop - scroll.scrollTop <= 24) cur = sec.dataset.cat;
      }
      setActive(cur);
    }, { passive: true });

    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      if (!q) {
        exitSearch();
        scroll.scrollTop = 0;
        setActive('search');
        return;
      }
      const idx = getEmojiSearchIndex(data, orderedCats);
      const res = [];
      for (let i = 0; i < idx.length; i++) {
        if (idx[i].hay.includes(q)) res.push(idx[i].e);
      }
      if (cache.recentSec) cache.recentSec.hidden = true;
      for (const c of orderedCats) cache.sections[c.id].hidden = true;
      if (cache.searchSec) cache.searchSec.remove();
      cache.searchSec = res.length
        ? h('section', { class: 'xcc-emoji-sec', 'data-cat': 'search', 'aria-label': 'Search results' }, [
            h('div', { class: 'xcc-emoji-sec-head' }, [h('h3', { text: 'Search results' })]),
            h('div', { class: 'xcc-emoji-grid' }, res.map((e) => makeEmojiBtn(e, cache.skin))),
          ])
        : h('div', { class: 'xcc-emoji-empty' }, [h('b', { text: 'No emoji found' }), 'Try searching for something else.']);
      scroll.insertBefore(cache.searchSec, scroll.firstChild);
      scroll.scrollTop = 0;
      setActive('search');
    });

    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') cache.closeActive?.(); });
    root.addEventListener('keydown', stop);
    root.addEventListener('mousedown', stop);

    return cache;
  }

  function prewarmEmojiPicker() {
    const data = emojiData();
    if (!data.categories?.length) return;
    if (!emojiDomCache || emojiDomCache.data !== data) {
      emojiDomCache = createEmojiCache(data, store.get(SKIN_KEY, 'none'));
    }
    getEmojiSearchIndex(data, emojiDomCache.orderedCats);
    emojiDomCache.scheduleHydration();
  }

  function openEmojiPicker({ anchor, composerEl, layer, onPick, onClose }) {
    const data = emojiData();
    const curSkin = store.get(SKIN_KEY, 'none');
    if (!emojiDomCache || emojiDomCache.data !== data) {
      emojiDomCache = createEmojiCache(data, curSkin);
    }
    const cache = emojiDomCache;
    if (cache.skin !== curSkin) {
      cache.skin = curSkin;
      cache.renderSkins(false);
    }
    if (cache.input.value) {
      cache.input.value = '';
      cache.exitSearch();
    }
    cache.syncRecent(false);
    cache.onPick = onPick;
    cache.onClose = onClose;
    cache.anchor = anchor;
    cache.layer = layer;
    cache.setActive('search');

    const root = cache.root;
    layer.append(root);
    cache.scroll.scrollTop = 0;
    function place() {
      const lr = layer.getBoundingClientRect();
      const GAP = 8;
      if (composerEl) {
        const cr = composerEl.getBoundingClientRect();
        const W = Math.min(340, Math.max(240, cr.width - 16, Math.min(336, lr.width - 16)));
        const maxH = Math.max(240, cr.top - lr.top - GAP - 8);
        const H = Math.min(410, maxH);
        root.style.width = W + 'px';
        root.style.height = H + 'px';
        let left = cr.left - lr.left + (cr.width - W) / 2;
        left = Math.max(8, Math.min(left, lr.width - W - 8));
        let top = cr.top - lr.top - GAP - H;
        const above = top >= 8 || (lr.bottom - cr.bottom) < H + GAP;
        if (!above) top = Math.min(lr.height - H - 8, cr.bottom - lr.top + GAP);
        root.style.left = Math.round(left) + 'px';
        root.style.top = Math.round(Math.max(8, top)) + 'px';
        root.classList.toggle('xcc-below', !above);
        root.classList.toggle('xcc-above', above);
        return;
      }
      if (!anchor) { root.style.left = '8px'; root.style.top = '8px'; return; }
      const ar = anchor.getBoundingClientRect();
      // v1.4.58: in the PiP Quote/Repost composer keep the picker inside the composer modal.
      const pipModal = layer?.classList?.contains('xcp-root') ? anchor.closest('.xcc-modal') : null;
      if (pipModal) {
        const mr = pipModal.getBoundingClientRect();
        const pad = 8;
        const bl = Math.max(mr.left, lr.left) - lr.left + pad;
        const bt = Math.max(mr.top, lr.top) - lr.top + pad;
        const br = Math.min(mr.right, lr.right) - lr.left - pad;
        const bb = Math.min(mr.bottom, lr.bottom) - lr.top - pad;
        const W = Math.max(160, Math.min(336, br - bl));
        const H = Math.max(140, Math.min(410, bb - bt));
        root.style.width = W + 'px';
        root.style.height = H + 'px';
        let left = ar.left + ar.width / 2 - W / 2 - lr.left;
        left = Math.max(bl, Math.min(left, br - W));
        const spaceAbove = ar.top - lr.top - bt;
        const above = spaceAbove >= H + GAP || (bb - (ar.bottom - lr.top)) < H + GAP;
        let top = above ? ar.top - lr.top - GAP - H : ar.bottom - lr.top + GAP;
        top = Math.max(bt, Math.min(top, bb - H));
        root.style.left = Math.round(left) + 'px';
        root.style.top = Math.round(top) + 'px';
        root.style.right = 'auto';
        root.style.bottom = 'auto';
        root.classList.toggle('xcc-below', !above);
        root.classList.toggle('xcc-above', above);
        root.style.setProperty('--xcc-arrow-x', (ar.left + ar.width / 2 - lr.left - left) + 'px');
        root.dataset.xcPipClamped = '1';
        return;
      }
      delete root.dataset.xcPipClamped;
      const W = Math.min(336, Math.max(240, lr.width - 16));
      const H = Math.min(410, Math.max(220, lr.height - 16));
      root.style.width = W + 'px';
      root.style.height = H + 'px';
      let left = ar.left + ar.width / 2 - W / 2 - lr.left;
      left = Math.max(8, Math.min(left, lr.width - W - 8));
      const above = ar.top - lr.top >= H + GAP || lr.bottom - ar.bottom < H + GAP;
      let top = above ? ar.top - lr.top - GAP - H : ar.bottom - lr.top + GAP;
      top = Math.max(8, Math.min(top, lr.height - H - 8));
      root.style.left = Math.round(left) + 'px'; root.style.top = Math.round(top) + 'px';
      root.classList.toggle('xcc-below', !above); root.classList.toggle('xcc-above', above);
      root.style.setProperty('--xcc-arrow-x', (ar.left + ar.width / 2 - lr.left - left) + 'px');
    }
    place();
    cache.scheduleHydration();
    const ownerDoc = (layer || root).ownerDocument || document;
    const onDoc = (e) => { if (!root.contains(e.target) && (!anchor || !anchor.contains(e.target))) close(); };
    setTimeout(() => ownerDoc.addEventListener('mousedown', onDoc, true), 0);
    function close() {
      ownerDoc.removeEventListener('mousedown', onDoc, true);
      if (cache.closeActive === close) cache.closeActive = null;
      root.remove();
      onClose?.();
    }
    cache.closeActive = close;
    cache.input.focus({ preventScroll: true });
    return { el: root, close, place };
  }

  // ---------------------------------------------------------------------------
  // GIF picker (modal like x.com/i/foundmedia/search)
  // ---------------------------------------------------------------------------
  const AUTOPLAY_KEY = 'xclip.composer.gif.autoplay';
  const GIF_CACHE_TTL = 5 * 60 * 1000;
  const gifCache = new Map();
  const gifInFlight = new Map();
  function fetchGifsCached(q, cur) {
    const key = `${q || ''}\0${cur || ''}`;
    const hit = gifCache.get(key);
    if (hit && Date.now() - hit.ts < GIF_CACHE_TTL) return Promise.resolve(hit.res);
    const inflight = gifInFlight.get(key);
    if (inflight) return inflight;
    const p = (q ? api.gifSearch(q, cur || undefined) : api.gifCategory('trending', cur || undefined))
      .then((res) => {
        gifInFlight.delete(key);
        if (gifCache.size > 40) gifCache.delete(gifCache.keys().next().value);
        gifCache.set(key, { ts: Date.now(), res });
        return res;
      }, (err) => { gifInFlight.delete(key); throw err; });
    gifInFlight.set(key, p);
    return p;
  }
  function prefetchTrendingGifs() {
    fetchGifsCached('', null).catch(() => {});
  }
  function pickGifThumb(g) {
    // Match native X (thumbnail_images[0]) for fast grid loading instead of multi-MB preview_image/full_image.
    const thumbs = g.thumbs || [];
    const thumb = thumbs.find((t) => t.height >= 100) || thumbs[0] || g.preview || g.original;
    const anim = thumb.url;
    const still = thumb.still || g.preview?.still || anim;
    return { anim, still };
  }
  const SAVED_GIFS_KEY = 'xclips_saved_gifs_v1';
  const SAVED_GIFS_EVENT = 'xclips:saved-gifs-changed';
  const STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
  function isVideoMediaUrl(u) {
    if (!u || typeof u !== 'string') return false;
    return /\.(mp4|webm|m4v)(?:[?#]|$)/i.test(u) || /\/tweet_video\//i.test(u);
  }

  function gifKey(g) {
    if (!g) return '';
    return String(g.id || g.original?.url || g.url || '');
  }
  // v1.4.64: canonical GIF identity. The same GIF can be saved by XClips' own picker (provider id such as
  // "tenor_123" plus tenor/giphy URLs) or from native X / posted GIFs (id "gif_<url>" / "x_gif_<name>" built
  // from the media URL). Compare every id and media URL a record carries, normalized, instead of only "id".
  const GIF_IDENTITY_FIELDS = ['url', 'gifUrl', 'mp4Url', 'previewUrl', 'stillUrl', 'thumb', 'thumbUrl'];
  function gifUrlTokens(u) {
    const out = [];
    let str = String(u || '').trim();
    if (!str || str.startsWith('data:') || str.startsWith('blob:')) return out;
    str = str.split('#')[0].split('?')[0];
    let m = str.match(/\/tweet_video(?:_thumb)?\/([^/?#]+?)(?:\.[a-z0-9]+)?$/i);
    if (m) { out.push('tw:' + m[1]); return out; }
    let host = '';
    let path = str;
    const hm = str.match(/^(?:https?:)?\/\/([^/]+)(\/.*)?$/i);
    if (hm) { host = hm[1].toLowerCase(); path = hm[2] || '/'; }
    try { path = decodeURIComponent(path); } catch { /* keep raw */ }
    const parts = path.split('/').filter(Boolean);
    if (!parts.length) return out;
    if (/(^|\.)tenor\.com$/.test(host)) {
      // Tenor: /<mediaId><AAAA-variant>/<name>.<ext>; variants (gif/mp4/png/tiny) share the media id.
      const seg = parts.length >= 2 ? parts[0] : parts[0].replace(/\.[a-z0-9]+$/i, '');
      out.push('tn:' + seg.replace(/AAAA[A-Za-z0-9]$/, ''));
      return out;
    }
    if (/(^|\.)giphy\.com$/.test(host)) {
      // Giphy: /media/(v1.<sig>/)<id>/<file>, /media/<id>/<file>
      const i = parts.indexOf('media');
      if (i >= 0 && parts.length > i + 1) {
        let id = parts[i + 1];
        if (/^v\d/i.test(id) && parts.length > i + 2) id = parts[i + 2];
        out.push('gp:' + id);
        return out;
      }
    }
    out.push('u:' + host + '/' + parts.join('/'));
    return out;
  }
  function gifIdentityTokens(g) {
    const out = new Set();
    if (!g) return out;
    if (typeof g === 'string') g = { id: g };
    const ids = [g.id, g.gifId, g.foundMediaOrigin?.id];
    for (const raw of ids) {
      if (raw == null || raw === '') continue;
      const id = String(raw);
      if (/^(?:gif_)?(?:https?:)?\/\//i.test(id) || /^gif_/.test(id) || /^x_gif_/.test(id)) {
        const inner = id.replace(/^gif_/, '');
        const xm = inner.match(/^x_gif_(.+)$/);
        if (xm) out.add('tw:' + xm[1]);
        else for (const t of gifUrlTokens(inner)) out.add(t);
        continue;
      }
      out.add('id:' + id);
      const pm = id.match(/^(?:tenor|giphy|riffsy)[_:-](.+)$/i);
      if (pm) out.add('id:' + pm[1]);
    }
    const urls = [];
    for (const f of GIF_IDENTITY_FIELDS) if (typeof g[f] === 'string') urls.push(g[f]);
    for (const o of [g.original, g.preview]) if (o && typeof o === 'object') { urls.push(o.url, o.still); }
    if (Array.isArray(g.thumbs)) for (const t of g.thumbs) { if (typeof t === 'string') urls.push(t); else if (t) urls.push(t.url, t.still); }
    for (const u of urls) for (const t of gifUrlTokens(u)) out.add(t);
    return out;
  }
  function gifTokensOverlap(a, b) {
    for (const t of a) if (b.has(t)) return true;
    return false;
  }
  function isSameSavedGif(a, b) {
    if (!a || !b) return false;
    return gifTokensOverlap(gifIdentityTokens(a), gifIdentityTokens(b));
  }
  function normalizeSavedGif(g) {
    const orig = g.original && g.original.url
      ? { url: g.original.url, still: g.original.still || g.stillUrl || g.original.url, width: Number(g.original.width) || 240, height: Number(g.original.height) || 180 }
      : { url: g.url || g.mp4Url || g.thumbUrl || '', still: g.stillUrl || g.thumbUrl || g.url || '', width: Number(g.width) || 240, height: Number(g.height) || 180 };
    const thumbs = Array.isArray(g.thumbs) && g.thumbs.length
      ? g.thumbs.map((t) => ({ url: t.url, still: t.still || orig.still || t.url, width: Number(t.width) || 200, height: Number(t.height) || 150 }))
      : [{ url: g.thumbUrl || orig.url, still: g.stillUrl || orig.still || orig.url, width: orig.width || 200, height: orig.height || 150 }];
    const preview = g.preview && g.preview.url
      ? { url: g.preview.url, still: g.preview.still || orig.still || g.preview.url, width: Number(g.preview.width) || orig.width, height: Number(g.preview.height) || orig.height }
      : { url: g.url || orig.url, still: g.stillUrl || orig.still || orig.url, width: orig.width, height: orig.height };
    const id = gifKey(g) || orig.url;
    return {
      id,
      title: g.title || g.altText || '',
      altText: g.altText || g.title || '',
      url: orig.url,
      thumbUrl: thumbs[0]?.url || orig.url,
      stillUrl: thumbs[0]?.still || preview.still || orig.still || orig.url,
      mp4Url: g.mp4Url || '',
      width: orig.width,
      height: orig.height,
      original: orig,
      preview,
      thumbs,
      foundMediaOrigin: g.foundMediaOrigin || { id, provider: g.provider?.name || (typeof g.provider === 'string' ? g.provider : '') },
      provider: typeof g.provider === 'object' && g.provider ? g.provider : { name: String(g.provider || ''), displayName: String(g.provider || '') },
      savedAt: Number(g.savedAt) || Date.now(),
    };
  }
  function mergeSavedGifLists(a, b) {
    // Union by canonical identity (not just id) so the same GIF saved from XClips and from native X
    // collapses into one entry. Keeps the newest savedAt and fills in any media fields the other copy has.
    const entries = [];
    for (const raw of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
      if (!raw) continue;
      const g = normalizeSavedGif(raw);
      if (!g.id || !g.original?.url) continue;
      entries.push(g);
    }
    const groups = [];
    for (const g of entries) {
      const toks = gifIdentityTokens(g);
      const hits = groups.filter((gr) => gifTokensOverlap(gr.toks, toks));
      if (!hits.length) { groups.push({ toks, items: [g] }); continue; }
      const base = hits[0];
      base.items.push(g);
      for (const t of toks) base.toks.add(t);
      for (const other of hits.slice(1)) {
        base.items.push(...other.items);
        for (const t of other.toks) base.toks.add(t);
        groups.splice(groups.indexOf(other), 1);
      }
    }
    const out = groups.map((gr) => {
      const sorted = gr.items.slice().sort((x, y) => (y.savedAt || 0) - (x.savedAt || 0));
      const keep = { ...sorted[0] };
      for (const o of sorted.slice(1)) {
        if (!keep.mp4Url && o.mp4Url) keep.mp4Url = o.mp4Url;
        if ((!keep.title || keep.title === 'GIF') && o.title && o.title !== 'GIF') { keep.title = o.title; keep.altText = o.altText || o.title; }
      }
      return keep;
    });
    return out.sort((x, y) => (y.savedAt || 0) - (x.savedAt || 0));
  }
  function savedListsDiffer(x, y) {
    const a = Array.isArray(x) ? x : [];
    const b = Array.isArray(y) ? y : [];
    return a.length !== b.length || JSON.stringify(a.map((g) => g && g.id)) !== JSON.stringify(b.map((g) => g && g.id));
  }
  function readSavedGifsLocal() {
    const list = store.get(SAVED_GIFS_KEY, []);
    const merged = mergeSavedGifLists(list, []);
    // Auto-dedupe: persist the cleaned list when stored duplicates collapse.
    if (Array.isArray(list) && merged.length < list.length) writeSavedGifsBoth(merged);
    return merged;
  }
  function writeSavedGifsBoth(list) {
    store.set(SAVED_GIFS_KEY, list);
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local?.set) {
        chrome.storage.local.set({ [SAVED_GIFS_KEY]: list });
      }
    } catch { /* ignore */ }
  }
  let savedGifsMem = null;
  function getSavedGifs() {
    if (!savedGifsMem) savedGifsMem = readSavedGifsLocal();
    return savedGifsMem;
  }
  function isGifSaved(g) {
    if (!g) return false;
    const k = gifKey(g);
    const toks = gifIdentityTokens(g);
    if (!k && !toks.size) return false;
    return getSavedGifs().some((x) => (k && x.id === k) || gifTokensOverlap(gifIdentityTokens(x), toks));
  }
  function syncSavedGifsStorage(onUpdated) {
    const localList = readSavedGifsLocal();
    savedGifsMem = localList;
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local?.get) {
        chrome.storage.local.get(SAVED_GIFS_KEY, (res) => {
          const remoteList = Array.isArray(res?.[SAVED_GIFS_KEY]) ? res[SAVED_GIFS_KEY] : [];
          const merged = mergeSavedGifLists(localList, remoteList);
          const changed = savedListsDiffer(merged, localList);
          savedGifsMem = merged;
          if (merged.length > 0 && (changed || savedListsDiffer(remoteList, merged))) {
            writeSavedGifsBoth(merged);
          }
          if (changed) onUpdated?.(merged);
        });
      }
    } catch { /* ignore */ }
    return localList;
  }
  function savedGifMatches(x, g, k) {
    if (k && x.id === k) return true;
    return isSameSavedGif(x, g);
  }
  // Remove every stored copy of this GIF (canonical match). Returns true if anything was removed.
  function removeSavedGif(g) {
    const list = getSavedGifs().slice();
    const k = gifKey(g);
    const kept = list.filter((x) => !savedGifMatches(x, g, k));
    if (kept.length === list.length) return false;
    savedGifsMem = kept;
    writeSavedGifsBoth(kept);
    notifySavedGifsChanged(kept);
    return true;
  }
  function toggleSavedGif(g) {
    let list = getSavedGifs().slice();
    const k = gifKey(g);
    const idx = list.findIndex((x) => savedGifMatches(x, g, k));
    let saved;
    if (idx >= 0) {
      // Already saved (possibly under another id/URL form): remove it and any duplicates, never re-add.
      list = list.filter((x) => !savedGifMatches(x, g, k));
      saved = false;
    } else {
      list = mergeSavedGifLists([normalizeSavedGif({ ...g, savedAt: Date.now() })], list);
      saved = true;
    }
    savedGifsMem = list;
    writeSavedGifsBoth(list);
    notifySavedGifsChanged(list);
    return saved;
  }
  const savedGifsSubs = new Set();
  function notifySavedGifsChanged(list) {
    const cur = Array.isArray(list) ? list : getSavedGifs();
    for (const fn of savedGifsSubs) { try { fn(cur); } catch { /* ignore */ } }
    try { window.dispatchEvent(new CustomEvent(SAVED_GIFS_EVENT, { detail: { count: cur.length } })); } catch { /* ignore */ }
  }
  function subscribeSavedGifs(fn) {
    savedGifsSubs.add(fn);
    return () => savedGifsSubs.delete(fn);
  }
  function refreshSavedGifsFromLocal() {
    savedGifsMem = readSavedGifsLocal();
    notifySavedGifsChanged(savedGifsMem);
    return savedGifsMem;
  }
  try {
    window.addEventListener('storage', (e) => {
      if (e.key && e.key.includes(SAVED_GIFS_KEY)) refreshSavedGifsFromLocal();
    });
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged?.addListener) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes?.[SAVED_GIFS_KEY]) {
          const remote = Array.isArray(changes[SAVED_GIFS_KEY].newValue) ? changes[SAVED_GIFS_KEY].newValue : [];
          savedGifsMem = mergeSavedGifLists(remote, []);
          store.set(SAVED_GIFS_KEY, savedGifsMem);
          if (savedListsDiffer(remote, savedGifsMem)) {
            try { chrome.storage.local.set({ [SAVED_GIFS_KEY]: savedGifsMem }); } catch { /* ignore */ }
          }
          notifySavedGifsChanged(savedGifsMem);
        }
      });
    }
  } catch { /* ignore */ }
  globalThis.XClipSavedGifs = {
    KEY: SAVED_GIFS_KEY,
    EVENT: SAVED_GIFS_EVENT,
    STAR_SVG,
    isVideoMediaUrl,
    key: gifKey,
    normalize: normalizeSavedGif,
    getAll: getSavedGifs,
    isSaved: isGifSaved,
    isSame: isSameSavedGif,
    identity: (g) => [...gifIdentityTokens(g)],
    toggle: toggleSavedGif,
    remove: removeSavedGif,
    sync: syncSavedGifsStorage,
    subscribe: subscribeSavedGifs,
    refresh: refreshSavedGifsFromLocal,
  };

  function openGifPicker({ layer, composerEl, anchor, onPick, onClose }) {
    const isDockedPop = !!composerEl;
    const root = h('div', { class: isDockedPop ? 'xcc xcc-gif-popover' : 'xcc xcc-gif-layer', role: 'dialog', 'aria-label': 'Search GIFs' });
    const input = h('input', { type: 'text', placeholder: 'Search for GIFs...', 'aria-label': 'Search for GIFs', autocomplete: 'off' });
    const clearBtn = h('button', { class: 'xcc-search-clear', type: 'button', 'aria-label': 'Clear', hidden: true, html: icon('close-sm'), onclick: () => { input.value = ''; clearBtn.hidden = true; if (activeTab === 'saved') renderSaved(''); else load(''); input.focus(); } });
    const search = h('div', { class: 'xcc-search', html: icon('search') }, [input, clearBtn]);
    const body = h('div', { class: 'xcc-gif-body' });
    let activeTab = 'search';
    const tabSearch = h('button', { class: 'xcc-gif-tab xcc-gif-title xcc-on', type: 'button', 'data-gif-tab': 'search', 'aria-selected': 'true', text: 'Search GIFs', onclick: () => switchTab('search') });
    const tabSaved = h('button', { class: 'xcc-gif-tab', type: 'button', 'data-gif-tab': 'saved', 'aria-selected': 'false', text: 'Saved', onclick: () => switchTab('saved') });
    const panel = h('div', { class: 'xcc-gif', role: 'dialog', 'aria-label': 'Search GIFs' }, [
      h('div', { class: 'xcc-gif-titlebar' }, [
        h('div', { class: 'xcc-gif-tabs', role: 'tablist' }, [
          tabSearch,
          h('span', { class: 'xcc-gif-tab-sep', 'aria-hidden': 'true', text: '|' }),
          tabSaved,
        ]),
        h('button', { class: 'xcc-iconbtn xcc-gif-close', type: 'button', 'aria-label': 'Close', html: icon('close-lg'), onclick: () => close() }),
      ]),
      h('div', { class: 'xcc-gif-searchwrap' }, [search]),
      body,
    ]);
    root.append(panel);
    root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
    root.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });

    let items = []; let renderedCount = 0; let cursor = null; let query = ''; let loading = false; let gen = 0;
    function layout(appendFrom = 0) {
      const innerW = Math.max(240, (body.clientWidth || 600) - 32);
      const target = 132; const gap = 8;
      if (!appendFrom) {
        body.querySelectorAll('.xcc-gif-row').forEach((r) => r.remove());
        renderedCount = 0;
      }
      let row = []; let ratioSum = 0; let tileIdx = appendFrom;
      const frag = document.createDocumentFragment();
      const flush = (last) => {
        if (!row.length) return;
        const avail = innerW - gap * (row.length - 1);
        let hgt = avail / ratioSum;
        if (last && hgt > target * 1.35) hgt = target;
        const r = h('div', { class: 'xcc-gif-row', style: 'height:' + hgt.toFixed(2) + 'px' });
        for (const g of row) {
          const w = ((g.original?.width || 240) / (g.original?.height || 180)) * hgt;
          const { anim, still } = pickGifThumb(g);
          const idx = tileIdx++;
          const isVid = isVideoMediaUrl(anim) || isVideoMediaUrl(g.mp4Url);
          const mediaSrc = isVid ? (isVideoMediaUrl(anim) ? anim : g.mp4Url) : anim;
          const imgEl = isVid
            ? h('video', {
                class: 'xcc-gif-vid' + (still && still !== mediaSrc ? ' xcc-loaded' : ''),
                src: mediaSrc,
                poster: still && still !== mediaSrc ? still : '',
                'aria-label': g.altText || g.title || 'GIF',
                autoplay: '',
                loop: '',
                muted: '',
                playsinline: '',
                preload: idx < 12 ? 'auto' : 'metadata',
              })
            : h('img', {
                alt: g.altText || g.title || '',
                src: anim,
                'data-anim': anim,
                'data-still': still,
                loading: idx < 20 ? 'eager' : 'lazy',
                decoding: 'async',
                fetchpriority: idx < 10 ? 'high' : 'auto',
                draggable: 'false',
              });
          const markLoaded = () => imgEl.classList.add('xcc-loaded');
          if (isVid) {
            imgEl.muted = true;
            imgEl.addEventListener('loadeddata', markLoaded, { once: true });
            imgEl.addEventListener('canplay', markLoaded, { once: true });
            imgEl.addEventListener('error', markLoaded, { once: true });
            try { imgEl.play?.().catch(() => {}); } catch { /* ignore */ }
          } else {
            imgEl.addEventListener('load', markLoaded, { once: true });
            imgEl.addEventListener('error', markLoaded, { once: true });
            if (imgEl.complete && imgEl.naturalWidth > 0) markLoaded();
          }
          const saved = isGifSaved(g);
          const starTip = saved ? 'Remove from Favorites' : 'Add to Favorites';
          const starBtn = h('button', {
            class: 'xcc-gif-star' + (saved ? ' xcc-saved' : ''),
            type: 'button',
            'aria-label': starTip,
            'aria-pressed': String(saved),
            'data-tip': starTip,
            title: starTip,
            html: STAR_SVG,
            onclick: (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              const nowSaved = toggleSavedGif(g);
              const tip = nowSaved ? 'Remove from Favorites' : 'Add to Favorites';
              starBtn.classList.toggle('xcc-saved', nowSaved);
              starBtn.setAttribute('aria-pressed', String(nowSaved));
              starBtn.setAttribute('aria-label', tip);
              starBtn.setAttribute('data-tip', tip);
              starBtn.title = tip;
              if (activeTab === 'saved') renderSaved(input.value.trim());
            },
          });
          const bgStyle = still && still !== anim ? ';background-image:url("' + still.replace(/"/g, '%22') + '")' : '';
          const cell = h('div', {
            class: 'xcc-gif-cell',
            role: 'button',
            tabindex: '0',
            'data-gif-id': gifKey(g),
            'aria-label': g.altText || g.title || 'GIF',
            style: 'width:' + w.toFixed(2) + 'px;height:' + hgt.toFixed(2) + 'px' + bgStyle,
            onclick: () => pick(g),
            onkeydown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick(g); } },
          }, [imgEl, starBtn]);
          r.append(cell);
        }
        frag.append(r); row = []; ratioSum = 0;
      };
      for (let i = appendFrom; i < items.length; i++) {
        const g = items[i];
        row.push(g); ratioSum += (g.original?.width || 240) / (g.original?.height || 180);
        if (innerW / ratioSum <= target) flush(false);
      }
      flush(true);
      renderedCount = items.length;
      const msg = body.querySelector('.xcc-gif-msg');
      body.insertBefore(frag, msg || null);
    }
    function renderSaved(q = '') {
      gen++;
      loading = false;
      cursor = null;
      const all = getSavedGifs();
      const needle = q.trim().toLowerCase();
      items = needle
        ? all.filter((g) => [g.title, g.altText, g.provider?.displayName, g.id].filter(Boolean).join(' ').toLowerCase().includes(needle))
        : all.slice();
      body?.replaceChildren();
      if (!items.length) {
        body.append(h('div', {
          class: 'xcc-gif-msg',
          text: all.length ? 'No matching saved GIFs' : 'No saved GIFs yet — click the star on any GIF to save it.',
        }));
      } else {
        layout(0);
      }
    }
    function switchTab(tab) {
      if (activeTab === tab) return;
      activeTab = tab;
      tabSearch.classList.toggle('xcc-on', tab === 'search');
      tabSearch.setAttribute('aria-selected', String(tab === 'search'));
      tabSaved.classList.toggle('xcc-on', tab === 'saved');
      tabSaved.setAttribute('aria-selected', String(tab === 'saved'));
      input.value = '';
      clearBtn.hidden = true;
      if (tab === 'saved') {
        input.placeholder = 'Search saved GIFs...';
        input.setAttribute('aria-label', 'Search saved GIFs');
        renderSaved('');
      } else {
        input.placeholder = 'Search for GIFs...';
        input.setAttribute('aria-label', 'Search for GIFs');
        load('');
      }
      input.focus({ preventScroll: true });
    }
    async function load(q, more) {
      const my = more ? gen : ++gen;
      const curArg = more ? cursor : null;
      const cacheKey = `${q || ''}\0${curArg || ''}`;
      const syncHit = gifCache.get(cacheKey);
      const isFreshHit = !!(syncHit && Date.now() - syncHit.ts < GIF_CACHE_TTL);
      if (!more) {
        items = []; renderedCount = 0; cursor = null;
        if (!isFreshHit) body?.replaceChildren(h('div', { class: 'xcc-spinner' }));
        else body?.replaceChildren();
      }
      query = q; loading = true;
      try {
        const res = isFreshHit ? syncHit.res : await fetchGifsCached(q, curArg);
        if (my !== gen) return;
        body.querySelector('.xcc-spinner')?.remove();
        const prevLen = items.length;
        items = items.concat(res.items); cursor = res.cursor;
        if (!items.length) body?.replaceChildren(h('div', { class: 'xcc-gif-msg', text: 'No GIFs found' }));
        else layout(more ? prevLen : 0);
      } catch (e) {
        if (my !== gen) return;
        body?.replaceChildren(h('div', { class: 'xcc-gif-msg', text: ('Couldn’t load GIFs. ' + (e.message || '')).trim() }));
      } finally { if (my === gen) loading = false; }
    }
    body.addEventListener('scroll', () => { if (activeTab === 'search' && !loading && cursor && body.scrollTop + body.clientHeight > body.scrollHeight - 400) load(query, true); });
    let tmr;
    input.addEventListener('input', () => {
      clearBtn.hidden = !input.value;
      if (activeTab === 'saved') { renderSaved(input.value); return; }
      clearTimeout(tmr);
      tmr = setTimeout(() => load(input.value.trim()), 200);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        clearTimeout(tmr);
        if (activeTab === 'saved') renderSaved(input.value);
        else load(input.value.trim());
      }
    });
    function syncVisibleStars() {
      if (!root.isConnected) return;
      if (activeTab === 'saved') renderSaved(input.value);
      else {
        for (const cell of body.querySelectorAll('.xcc-gif-cell')) {
          const id = cell.dataset.gifId;
          const star = cell.querySelector('.xcc-gif-star');
          if (!star || !id) continue;
          const saved = getSavedGifs().some((x) => x.id === id);
          const tip = saved ? 'Remove from Favorites' : 'Add to Favorites';
          star.classList.toggle('xcc-saved', saved);
          star.setAttribute('aria-pressed', String(saved));
          star.setAttribute('aria-label', tip);
          star.setAttribute('data-tip', tip);
          star.title = tip;
        }
      }
    }
    const unsubSaved = subscribeSavedGifs(() => syncVisibleStars());
    const onDocGif = (e) => {
      if (!root.contains(e.target) && (!anchor || !anchor.contains(e.target))) close();
    };
    const onEscGif = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
    };
    function placeGif() {
      if (!isDockedPop) return;
      const lr = layer.getBoundingClientRect();
      const cr = composerEl.getBoundingClientRect();
      const GAP = 8;
      const W = Math.min(368, Math.max(260, cr.width - 16, Math.min(352, lr.width - 16)));
      const maxH = Math.max(260, cr.top - lr.top - GAP - 8);
      const H = Math.min(440, maxH);
      root.style.width = W + 'px';
      root.style.height = H + 'px';
      let left = cr.left - lr.left + (cr.width - W) / 2;
      left = Math.max(8, Math.min(left, lr.width - W - 8));
      let top = cr.top - lr.top - GAP - H;
      if (top < 8) top = Math.max(8, Math.min(lr.height - H - 8, cr.bottom - lr.top + GAP));
      root.style.left = Math.round(left) + 'px';
      root.style.top = Math.round(top) + 'px';
    }
    function pick(g) { close(); onPick(g); }
    const ownerDoc = (layer || root).ownerDocument || document;
    function close() {
      ownerDoc.removeEventListener('mousedown', onDocGif, true);
      ownerDoc.removeEventListener('keydown', onEscGif, true);
      unsubSaved();
      root.remove();
      onClose?.();
    }
    layer.append(root);
    if (isDockedPop) {
      placeGif();
      setTimeout(() => ownerDoc.addEventListener('mousedown', onDocGif, true), 0);
      ownerDoc.addEventListener('keydown', onEscGif, true);
    }
    syncSavedGifsStorage(() => syncVisibleStars());
    load('');
    input.focus({ preventScroll: true });
    return { el: root, close, place: placeGif, _load: load, _switchTab: switchTab };
  }

  // ---------------------------------------------------------------------------
  // The composer
  // ---------------------------------------------------------------------------
  const AUDIENCE = [
    { id: null, label: 'Everyone', status: 'Everyone can reply', icon: 'globe-fill' },
    { id: 'Community', label: 'Accounts you follow', status: 'Accounts you follow can reply', icon: 'people' },
    { id: 'Verified', label: 'Verified accounts', status: 'Only Verified accounts can reply', icon: 'verified-premium' },
    { id: 'ByInvitation', label: 'Only accounts you mention', status: 'Only accounts you mention can reply', icon: 'at' },
  ];

  // ---------------------------------------------------------------------------
  // Location cache & prefetch (15-min persistent + in-memory cache, deduplicated)
  // ---------------------------------------------------------------------------
  const LOC_CACHE_KEY = 'xclips_loc_cache_v1';
  const LOC_CACHE_TTL = 15 * 60 * 1000;
  const locMemCache = new Map();
  const locInFlight = new Map();
  let locCacheLoaded = false;
  let locCoordsCache = null;

  function hydrateLocCache() {
    if (locCacheLoaded) return;
    locCacheLoaded = true;
    const saved = store.get(LOC_CACHE_KEY, null);
    if (saved && typeof saved === 'object') {
      for (const [k, v] of Object.entries(saved)) {
        if (v && v.res && typeof v.ts === 'number') locMemCache.set(k, v);
      }
    }
  }
  function persistLocCache() {
    const out = {};
    let count = 0;
    for (const [k, v] of locMemCache.entries()) {
      out[k] = v;
      if (++count >= 30) break;
    }
    store.set(LOC_CACHE_KEY, out);
  }
  function getLocCacheEntry(key) {
    hydrateLocCache();
    const hit = locMemCache.get(key);
    if (!hit) return null;
    return { res: hit.res, fresh: Date.now() - hit.ts < LOC_CACHE_TTL };
  }
  function setLocCacheEntry(key, res) {
    hydrateLocCache();
    if (locMemCache.size >= 30 && !locMemCache.has(key)) locMemCache.delete(locMemCache.keys().next().value);
    locMemCache.set(key, { ts: Date.now(), res });
    persistLocCache();
  }
  function getGeoCoordsFast() {
    if (locCoordsCache && Date.now() - locCoordsCache.ts < LOC_CACHE_TTL) {
      return Promise.resolve(locCoordsCache.coords);
    }
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error('No geolocation'));
      navigator.geolocation.getCurrentPosition(
        (pos) => { locCoordsCache = { coords: pos.coords, ts: Date.now() }; resolve(pos.coords); },
        (err) => reject(err),
        { enableHighAccuracy: false, maximumAge: 300000, timeout: 6000 }
      );
    });
  }
  function fetchNearbyPlaces(forceRefresh = false) {
    const key = '';
    if (!forceRefresh) {
      const hit = getLocCacheEntry(key);
      if (hit && hit.fresh) return Promise.resolve(hit.res);
    }
    const inflight = locInFlight.get(key);
    if (inflight) return inflight;
    const p = getGeoCoordsFast()
      .then((coords) => api.searchPlaces(coords))
      .then((res) => {
        locInFlight.delete(key);
        if (res && Array.isArray(res.places)) setLocCacheEntry(key, res);
        return res;
      }, (err) => {
        locInFlight.delete(key);
        throw err;
      });
    locInFlight.set(key, p);
    return p;
  }
  function fetchSearchPlaces(q) {
    const key = q.trim().toLowerCase();
    const hit = getLocCacheEntry(key);
    if (hit && hit.fresh) return Promise.resolve(hit.res);
    const inflight = locInFlight.get(key);
    if (inflight) return inflight;
    const p = api.searchPlaces(q.trim()).then((res) => {
      locInFlight.delete(key);
      if (res && Array.isArray(res.places)) setLocCacheEntry(key, res);
      return res;
    }, (err) => {
      locInFlight.delete(key);
      throw err;
    });
    locInFlight.set(key, p);
    return p;
  }
  function prefetchNearbyPlaces() {
    if (!navigator.geolocation) return;
    const hit = getLocCacheEntry('');
    if (hit && hit.fresh) return;
    fetchNearbyPlaces(false).catch(() => {});
  }

  function open(opts) {
    const o = { mode: 'reply', ...opts };
    const tweet = o.tweet || {};
    const isQuote = o.mode === 'quote';
    const baseLayer = o.layer || (isQuote ? o.container : (o.container?.closest?.('.xc-root') || o.container)) || document.body;
    const getLayer = () => (root?.isConnected && root.closest?.('.xc-root')) || (o.container?.isConnected && o.container.closest?.('.xc-root')) || baseLayer;
    const getDoc = () => (getLayer()?.ownerDocument) || document;
    const getWin = () => getDoc().defaultView || window;
    const state = {
      text: '', media: [], gif: null, disclosure: { paid: false, ai: false }, audience: AUDIENCE[0], place: null,
      scheduleAt: null, sending: false, premium: cfg.premium, maxLen: 280, geoEnabled: false, viewer: o.viewer || cfg.viewer || null,
      draftId: null,
    };

    const textarea = h('textarea', { rows: '1', placeholder: isQuote ? 'Add a comment' : 'Post your reply', 'aria-label': isQuote ? 'Add a comment' : 'Post text', spellcheck: 'true', dir: 'ltr' });
    const hl = h('div', { class: 'xcc-editor-hl', 'aria-hidden': 'true' });
    const editor = h('div', { class: 'xcc-editor' }, [hl, textarea]);
    const mediaBox = h('div', { class: 'xcc-media', hidden: true });
    const discPreview = h('div', { class: 'xcc-disclosure-preview', hidden: true });
    const placeTag = h('button', { class: 'xcc-location-tag', type: 'button', hidden: true });
    const schedFor = h('div', { class: 'xcc-scheduled-for', hidden: true });
    const upsell = h('div', { class: 'xcc-upsell', hidden: true }, [
      h('p', { text: 'Upgrade to Plus to write longer posts and Articles.' }),
      h('button', { class: 'xcc-upsell-btn', type: 'button', text: 'Upgrade to Plus', onclick: () => { o.onNavigate?.('/i/premium_sign_up'); navigateNative('/i/premium_sign_up', { referring_page: 'post-composer' }); } }),
    ]);
    const avatarImg = h('img', { alt: '' });
    avatarImg.referrerPolicy = 'no-referrer';
    avatarImg.hidden = true;
    avatarImg.addEventListener('error', () => { avatarImg.hidden = true; avatarImg.removeAttribute('src'); });
    const setAvatarUrl = (url) => {
      const u = typeof url === 'string' ? url.trim() : '';
      if (u && /^(https?:|data:image\/|blob:)/i.test(u)) {
        if (avatarImg.src !== u) avatarImg.src = u;
        avatarImg.hidden = false;
      } else {
        avatarImg.hidden = true;
        avatarImg.removeAttribute('src');
      }
    };
    const seedViewer = state.viewer || api.cachedViewer;
    if (seedViewer?.avatar) {
      if (!state.viewer) state.viewer = seedViewer;
      setAvatarUrl(seedViewer.avatar);
    }
    const avatar = h('div', { class: 'xcc-avatar' }, [avatarImg]);

    // counter (legacy x.com countdown circle)
    const ring = h('div', { class: 'xcc-counter', hidden: true, 'data-testid': 'countdown-circle' });
    const sendBtn = h('button', { class: 'xcc-send', type: 'button', disabled: true, 'data-testid': isQuote ? 'tweetButton' : 'tweetButtonInline', text: isQuote ? 'Post' : 'Reply' });

    const tool = (name, label, iconName, onclick) => h('button', { class: 'xcc-tool', type: 'button', 'aria-label': label, 'data-tip': label, 'data-tool': name, html: icon(iconName), onclick });
    const tMedia = tool('media', 'Media', 'photo', () => fileInput.click());
    const tGif = tool('gif', 'GIF', 'gif', () => openGif());
    tGif.addEventListener('pointerenter', prefetchTrendingGifs, { passive: true });
    setTimeout(prefetchTrendingGifs, 150);
    const tPoll = tool('poll', 'Poll', 'bulleted-list', () => {});
    const tEmoji = tool('emoji', 'Emoji', 'emoji-smile', () => toggleEmoji());
    tEmoji.addEventListener('pointerenter', () => setTimeout(prewarmEmojiPicker, 0), { passive: true });
    tEmoji.addEventListener('focus', () => setTimeout(prewarmEmojiPicker, 0), { passive: true });
    const tSched = tool('schedule', 'Schedule', 'calendar-schedule', () => openSchedule());
    const tGeo = tool('location', 'Tag location', 'location-legacy', () => openPlaces());
    tGeo.addEventListener('pointerenter', () => { if (state.geoEnabled) prefetchNearbyPlaces(); }, { passive: true });
    tGeo.addEventListener('focus', () => { if (state.geoEnabled) prefetchNearbyPlaces(); }, { passive: true });
    const tDisc = tool('disclosure', 'Content disclosure', 'flag', () => openDisclosure());
    const fileInput = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime', multiple: true, hidden: true });
    const tools = isQuote ? [tMedia, tGif, tPoll, tEmoji, tSched, tGeo, tDisc] : [tMedia, tGif, tEmoji, tGeo, tDisc];
    const toolbar = h('div', { class: 'xcc-toolbar', 'data-testid': 'toolBar' }, [h('div', { class: 'xcc-tools', role: 'tablist' }, tools), h('div', { class: 'xcc-right' }, [ring, sendBtn]), fileInput]);

    let root; let modal = null;
    const quotedCard = isQuote ? h('div', { class: 'xcc-quoted', 'data-testid': 'quotedPost' }, [
      h('div', { class: 'xcc-quoted-head' }, [
        h('div', { class: 'xcc-quoted-avatar' }, [h('img', { alt: '', src: tweet.avatar || '' })]),
        h('span', { class: 'xcc-quoted-name', text: tweet.name || '' }),
        tweet.verified ? h('span', { class: `xcc-quoted-badge${tweet.verifiedType === 'Business' ? ' xcc-gold' : tweet.verifiedType === 'Government' ? ' xcc-grey' : ''}`, html: VERIFIED_SVG }) : null,
        tweet.affiliateBadge ? h('img', { class: 'xcc-quoted-aff', alt: '', src: tweet.affiliateBadge }) : null,
        h('span', { class: 'xcc-quoted-handle', text: tweet.screenName ? `@${tweet.screenName}` : '' }),
        tweet.createdAt ? h('span', { class: 'xcc-quoted-dot', 'aria-hidden': 'true', text: '·' }) : null,
        h('span', { class: 'xcc-quoted-time', text: tweet.createdAt ? relTime(tweet.createdAt) : '' }),
      ]),
      h('div', { class: 'xcc-quoted-text', text: tweet.text || '' }),
    ]) : null;
    const audienceBtn = isQuote ? h('button', { class: 'xcc-audience', type: 'button', html: icon('globe-fill') + '<span>Everyone can reply</span>', onclick: () => openAudience() }) : null;

    if (isQuote) {
      const drafts = h('button', { class: 'xcc-textbtn', type: 'button', text: 'Drafts', onclick: () => openDrafts() });
      modal = h('div', { class: 'xcc-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Quote post' }, [
        h('div', { class: 'xcc-modal-head' }, [h('button', { class: 'xcc-iconbtn', type: 'button', 'aria-label': 'Close', html: icon('close-lg'), onclick: () => requestClose() }), drafts]),
        h('div', { class: 'xcc-composer xcc-quote' }, [
          h('div', { class: 'xcc-row' }, [avatar, h('div', { class: 'xcc-body' }, [schedFor, editor, upsell, mediaBox, discPreview, placeTag, quotedCard, audienceBtn])]),
          h('div', { class: 'xcc-divider' }),
          toolbar,
        ]),
      ]);
      root = h('div', { class: 'xcc xcc-modal-layer' }, [modal]);
      root.addEventListener('mousedown', (e) => { if (e.target === root) requestClose(); });
    } else {
      const handle = tweet.screenName || '';
      const replying = h('div', { class: 'xcc-replying' }, ['Replying to ', h('a', { href: `/${handle}`, text: `@${handle}`, onclick: (e) => { e.preventDefault(); o.onNavigate?.(`/${handle}`); navigateNative(`/${handle}`); } })]);
      root = h('div', { class: 'xcc xcc-composer xcc-reply', 'data-testid': 'inline_reply_offscreen' }, [
        handle ? replying : null,
        h('div', { class: 'xcc-row' }, [avatar, h('div', { class: 'xcc-body' }, [editor, upsell, mediaBox, discPreview, placeTag, toolbar])]),
      ]);
    }
    root.addEventListener('keydown', (e) => {
      e.stopPropagation(); // keep XClip's own shortcuts (J/K/L, space…) out of the editor
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); send(); }
      if (e.key === 'Escape' && isQuote && !root.querySelector('.xcc-sheet')) requestClose();
    });
    root.addEventListener('wheel', stop, { passive: true });

    // ---------- state rendering ----------
    let lastMirror = null;
    let lastRingKey = null;
    let lastDiscKey = null;
    let lastPlaceKey = null;
    let lastSchedKey = null;
    let lastAudKey = null;
    let lastMediaKey = null;
    let inputRaf = 0;
    let inputThrottleTimer = 0;
    let lastRenderAt = 0;
    let hlTimer = 0;
    const HL_MASSIVE_THRESHOLD = 2500;
    // Persistent SVG + counter number nodes: updated in-place to eliminate innerHTML churn and MutationObserver storms on mass paste.
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const ringSvg = document.createElementNS(SVG_NS, 'svg');
    ringSvg.setAttribute('class', 'xcc-counter-ring');
    const ringBgCircle = document.createElementNS(SVG_NS, 'circle');
    ringBgCircle.setAttribute('cx', '50%'); ringBgCircle.setAttribute('cy', '50%'); ringBgCircle.setAttribute('fill', 'none'); ringBgCircle.setAttribute('stroke', 'var(--xcc-border)');
    const ringFgCircle = document.createElementNS(SVG_NS, 'circle');
    ringFgCircle.setAttribute('cx', '50%'); ringFgCircle.setAttribute('cy', '50%'); ringFgCircle.setAttribute('fill', 'none');
    const ringFillGroup = document.createElementNS(SVG_NS, 'g');
    const ringClipId = `xcc-fill-${++fillSeq}`;
    const ringClip = document.createElementNS(SVG_NS, 'clipPath');
    ringClip.setAttribute('id', ringClipId);
    const ringClipCircle = document.createElementNS(SVG_NS, 'circle');
    ringClip.appendChild(ringClipCircle);
    const ringFillRect = document.createElementNS(SVG_NS, 'rect');
    ringFillRect.setAttribute('class', 'xcc-counter-fill');
    ringFillRect.setAttribute('clip-path', `url(#${ringClipId})`);
    ringFillGroup.append(ringClip, ringFillRect);
    ringFillGroup.style.display = 'none';
    ringSvg.append(ringBgCircle, ringFgCircle, ringFillGroup);
    const ringNumEl = document.createElement('span');
    ringNumEl.className = 'xcc-counter-num';
    ring.append(ringSvg);

    function hasContent() { return state.text.trim().length > 0 || state.media.length > 0 || !!state.gif; }
    function limits() { return state.premium ? { max: state.maxLen, warn: state.maxLen - 80, std: 280 } : { max: 280, warn: 260, std: 280 }; }
    function syncOverflowMirror(p, L, scrollTopSnapshot, clientW) {
      const count = p.weightedLength;
      if (count > L.max && p.validRangeEnd < state.text.length - 1) {
        // Above HL_MASSIVE_THRESHOLD (mass paste), avoid duplicating multi-KB DOM text or creating scroll desync;
        // hide the mirror and apply a lightweight CSS overflow tint instead.
        if (state.text.length > L.max + HL_MASSIVE_THRESHOLD) {
          if (lastMirror !== 'MASSIVE') {
            lastMirror = 'MASSIVE';
            hl.textContent = '';
            hl.hidden = true;
            editor.classList.add('xcc-massive-over');
          }
          return;
        }
        editor.classList.remove('xcc-massive-over');
        const cut = p.validRangeEnd + 1;
        const mirrorKey = 'M' + cut + ':' + state.text.length + ':' + state.text.slice(Math.max(0, cut - 16), Math.min(state.text.length, cut + 32));
        if (mirrorKey !== lastMirror) {
          lastMirror = mirrorKey;
          hl.hidden = false;
          if (clientW > 0) hl.style.width = clientW + 'px';
          hl.innerHTML = esc(state.text.slice(0, cut)) + '<mark>' + esc(state.text.slice(cut)) + '</mark>\u200b';
        } else if (clientW > 0 && hl.style.width !== clientW + 'px') {
          hl.style.width = clientW + 'px';
        }
        if (scrollTopSnapshot != null) hl.scrollTop = scrollTopSnapshot;
      } else if (lastMirror !== '') {
        lastMirror = '';
        hl.textContent = '';
        hl.hidden = true;
        editor.classList.remove('xcc-massive-over');
      }
    }
    function render(fromInput = false) {
      lastRenderAt = performance.now();
      syncDir();
      // Read scrollTop + clientWidth BEFORE any DOM writes to prevent forced synchronous layout reflow.
      const prevScrollTop = hl.hidden ? null : textarea.scrollTop;
      const taClientW = cachedEditorW || textarea.clientWidth;
      // Adaptive spellcheck: Chromium's spellchecker stalls on long unbroken non-dictionary text (e.g. "ffff...").
      const wantSpell = state.text.length < 600;
      if (textarea.spellcheck !== wantSpell) textarea.spellcheck = wantSpell;
      const L = limits();
      const p = weigh(state.text, L.max);
      const count = p.weightedLength;
      // overflow highlight (chars past the limit get X's red200 background)
      clearTimeout(hlTimer);
      hlTimer = 0;
      syncOverflowMirror(p, L, prevScrollTop, taClientW);
      // countdown circle (X): blue ring over the standard 280; number inside once near the limit (last 20; long-post accounts: the last 20 before 280 and the last 80 of the max),
      // yellow near the max, red from the max on (negative numbers), hidden at -10.
      const remaining = L.max - count;
      ring.hidden = count <= 0;
      const stdWindow = !!state.premium && count >= 260 && count <= 280;
      const nearMax = count >= L.warn;
      const big = nearMax || stdWindow;
      const num = (stdWindow && !nearMax) ? 280 - count : remaining;
      const size = big ? 28.5 : 20; let r = (size - 2) / 2; // native ring: 76px of a 96px Reply button = 28.5 css px
      let strokeW = 2;
      const color = count >= L.max ? 'var(--xcc-red)' : nearMax ? 'var(--xcc-yellow)' : 'var(--xcc-blue)';
      const prog = Math.min(count / L.std, 1);
      const fillFrac = state.premium && count > L.std ? Math.max(Math.min(count / L.max, 1), 0.1) : 0;
      const ringKey = `${count > 0 ? 1 : 0}|${size}|${color}|${prog.toFixed(4)}|${fillFrac.toFixed(3)}|${big ? num : ''}|${remaining <= -10 ? 0 : 1}`;
      if (ringKey !== lastRingKey) {
        lastRingKey = ringKey;
        if (fillFrac > 0) {
          strokeW = (size / 20) * 1.3;
          r = size / 2 - strokeW / 2;
          const fr = (size / 20) * 8.4, c = size / 2;
          const hVal = 2 * fillFrac;
          const yTop = c + fr - hVal * fr;
          ringFillGroup.setAttribute('transform', `rotate(90 ${c} ${c})`);
          ringClipCircle.setAttribute('cx', String(c));
          ringClipCircle.setAttribute('cy', String(c));
          ringClipCircle.setAttribute('r', String(fr));
          ringFillRect.setAttribute('data-frac', String(fillFrac));
          ringFillRect.setAttribute('x', String(c - fr));
          ringFillRect.setAttribute('y', String(yTop));
          ringFillRect.setAttribute('width', String(2 * fr));
          ringFillRect.setAttribute('height', String(c + fr - yTop));
          ringFillRect.setAttribute('fill', color);
          ringFillGroup.style.display = '';
        } else {
          ringFillGroup.style.display = 'none';
        }
        const circ = 2 * Math.PI * r;
        ringSvg.setAttribute('width', String(size));
        ringSvg.setAttribute('height', String(size));
        ringSvg.setAttribute('viewBox', `0 0 ${size} ${size}`);
        ringSvg.style.opacity = remaining <= -10 ? '0' : '1';
        ringBgCircle.setAttribute('r', String(r));
        ringBgCircle.setAttribute('stroke-width', String(strokeW));
        ringFgCircle.setAttribute('r', String(r));
        ringFgCircle.setAttribute('stroke', color);
        ringFgCircle.setAttribute('stroke-width', String(strokeW));
        ringFgCircle.setAttribute('stroke-dasharray', String(circ));
        ringFgCircle.setAttribute('stroke-dashoffset', String((1 - prog) * circ));
        if (big) {
          ringNumEl.className = 'xcc-counter-num' + (remaining <= 0 ? ' xcc-red' : nearMax ? ' xcc-yellow' : '');
          const numStr = String(num);
          if (ringNumEl.textContent !== numStr) ringNumEl.textContent = numStr;
          if (ringNumEl.parentNode !== ring) ring.append(ringNumEl);
        } else if (ringNumEl.parentNode === ring) {
          ringNumEl.remove();
        }
      }
      ring.setAttribute('aria-valuenow', String(Math.floor(prog * 100)));
      ring.dataset.remaining = String(remaining);
      ring.dataset.color = count >= L.max ? 'red' : count >= L.warn ? 'yellow' : 'blue';
      upsell.hidden = !(count > L.max && !state.premium);
      const over = count > L.max;
      sendBtn.disabled = state.sending || !(hasContent() || isQuote) || over // native: a quote can be posted with no comment
        || state.media.some((m) => !m.mediaId);
      sendBtn.textContent = state.scheduleAt ? 'Schedule' : (isQuote ? 'Post' : 'Reply');
      // toolbar enable rules (x.com legacy composer)
      const mediaFull = state.media.length >= 4 || state.media.some((m) => m.kind !== 'image') || !!state.gif;
      tMedia.disabled = mediaFull;
      tGif.disabled = state.media.length > 0 || !!state.gif;
      tPoll.disabled = isQuote || state.media.length > 0 || !!state.gif; // native: no polls on quotes
      tSched.disabled = (isQuote && state.text === '' && !state.media.length && !state.gif) || !!state.audience.id;
      tGeo.disabled = !state.geoEnabled;
      const discKey = `${state.disclosure.paid ? 1 : 0}${state.disclosure.ai ? 1 : 0}`;
      if (discKey !== lastDiscKey) {
        lastDiscKey = discKey;
        tDisc.innerHTML = icon(state.disclosure.paid || state.disclosure.ai ? 'flag-fill' : 'flag');
        discPreview.hidden = !(state.disclosure.paid || state.disclosure.ai);
        discPreview.innerHTML = `${state.disclosure.paid ? `<span>${icon('flag')}Paid partnership</span>` : ''}${state.disclosure.ai ? `<span>${icon('sparkles')}Made with AI</span>` : ''}`;
      }
      const placeKey = state.place ? (state.place.id + '|' + (state.place.full_name || state.place.name)) : '';
      if (placeKey !== lastPlaceKey) {
        lastPlaceKey = placeKey;
        placeTag.hidden = !state.place;
        if (state.place) placeTag.innerHTML = `${icon('location-pin')}<span>${esc(state.place.full_name || state.place.name)}</span>`;
      }
      const schedKey = state.scheduleAt ? String(state.scheduleAt.getTime()) : '';
      if (schedKey !== lastSchedKey) {
        lastSchedKey = schedKey;
        schedFor.hidden = !state.scheduleAt;
        if (state.scheduleAt) schedFor.innerHTML = `${icon('calendar-schedule')}<span>Will send on ${esc(state.scheduleAt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))} at ${esc(state.scheduleAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }))}</span>`;
      }
      if (audienceBtn) {
        const audKey = state.audience.icon + '|' + state.audience.status;
        if (audKey !== lastAudKey) {
          lastAudKey = audKey;
          audienceBtn.innerHTML = `${icon(state.audience.icon === 'globe-fill' ? 'globe-fill' : state.audience.icon)}<span>${esc(state.audience.status)}</span>`;
        }
      }
      const mediaKey = state.gif ? `G:${state.gif.id}:${state.gif.mediaId ? 1 : 0}` : state.media.map((m) => `${m.url}:${m.mediaId ? 1 : 0}:${Math.round((m.progress || 0) * 100)}`).join('|');
      if (mediaKey !== lastMediaKey) {
        lastMediaKey = mediaKey;
        renderMedia();
      }
      autosize();
    }
    let lastLen = 0, lastWidth = -1, cachedEditorW = 0, atMaxHeight = false;
    function autosize() {
      const len = textarea.value.length;
      const w = cachedEditorW || (cachedEditorW = textarea.clientWidth);
      // Fast path: once at max height and text only grew at same width, skip ALL layout reads/writes!
      if (atMaxHeight && len >= lastLen && w === lastWidth) {
        lastLen = len;
        return;
      }
      const vh = getWin().innerHeight || 760;
      const maxH = isQuote ? Math.min(360, Math.round(vh * 0.48)) : Math.min(300, Math.round(vh * 0.40));
      if (len > 30000) {
        lastLen = len; lastWidth = w; atMaxHeight = true;
        const wantMax = maxH + 'px';
        if (textarea.style.height !== wantMax) textarea.style.height = wantMax;
        return;
      }
      if (len < lastLen || w !== lastWidth) {
        textarea.style.height = '24px';
        atMaxHeight = false;
      }
      lastLen = len; lastWidth = w;
      const sh = textarea.scrollHeight;
      const clamped = Math.min(maxH, Math.max(24, sh));
      atMaxHeight = sh >= maxH - 1;
      const want = clamped + 'px';
      if (textarea.style.height !== want) textarea.style.height = want;
    }
    function renderMedia() {
      const all = state.gif ? [{ kind: 'gif', url: state.gif.preview?.url || state.gif.original.url, poster: state.gif.stillUrl || state.gif.preview?.still || '', mediaId: state.gif.mediaId, progress: state.gif.mediaId ? 1 : 0.5 }] : state.media;
      mediaBox.hidden = !all.length;
      mediaBox.className = `xcc-media xcc-n${all.length}`;
      mediaBox?.replaceChildren(...all.map((m, i) => h('div', { class: 'xcc-media-item' }, [
        (m.kind === 'video' || isVideoMediaUrl(m.url)) ? h('video', { src: m.url, poster: m.poster || '', autoplay: m.kind === 'gif' ? '' : null, loop: m.kind === 'gif' ? '' : null, muted: true, playsinline: true }) : h('img', { alt: '', src: m.url }),
        h('button', { class: 'xcc-media-x', type: 'button', 'aria-label': 'Remove media', html: icon('close-sm'), onclick: () => { if (state.gif) state.gif = null; else state.media.splice(i, 1); render(); } }),
        m.kind === 'gif' ? h('span', { class: 'xcc-media-badge', text: 'GIF' }) : null,
        m.mediaId ? null : h('div', { class: 'xcc-media-progress' }, [h('i', { style: `width:${Math.round((m.progress || 0) * 100)}%` })]),
      ])));
    }
    // Same direction dir=auto gives (first strong character), without dir=auto's whole-text bidi pass on each layout.
    function syncDir() {
      const want = firstStrongDir(textarea.value);
      if (textarea.getAttribute('dir') !== want) { textarea.setAttribute('dir', want); hl.setAttribute('dir', want); }
    }
    textarea.addEventListener('paste', (e) => {
      const pastedLen = e.clipboardData?.getData('text/plain')?.length || 0;
      if (textarea.value.length + pastedLen >= 600 && textarea.spellcheck) {
        textarea.spellcheck = false;
      }
    });
    textarea.addEventListener('input', () => {
      state.text = textarea.value;
      if (state.text.length >= 600 && textarea.spellcheck) textarea.spellcheck = false;
      if (inputRaf || inputThrottleTimer) return;
      const elapsed = performance.now() - lastRenderAt;
      if (state.text.length > HL_MASSIVE_THRESHOLD && elapsed < 32) {
        inputThrottleTimer = setTimeout(() => {
          inputThrottleTimer = 0;
          if (root.isConnected) render(true);
        }, 32 - elapsed);
        return;
      }
      inputRaf = requestAnimationFrame(() => { inputRaf = 0; if (root.isConnected) render(true); });
    });
    textarea.addEventListener('scroll', () => { if (!hl.hidden) hl.scrollTop = textarea.scrollTop; });

    // ---------- media & drag-and-drop ----------
    const EXT_MIME = {
      jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
      mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/mp4', webm: 'video/webm',
    };
    function resolveMediaMime(file) {
      if (file?.type && (file.type.startsWith('image/') || file.type.startsWith('video/'))) return file.type;
      const ext = String(file?.name || '').split('.').pop().toLowerCase();
      return EXT_MIME[ext] || '';
    }
    function addMediaFiles(rawFiles) {
      const files = Array.from(rawFiles || []).filter((f) => f && resolveMediaMime(f));
      if (!files.length) return false;
      if (state.gif) state.gif = null;
      let added = false;
      for (const origFile of files) {
        if (state.media.length >= 4) break;
        const mime = resolveMediaMime(origFile);
        const f = origFile.type ? origFile : new File([origFile], origFile.name || 'media', { type: mime });
        const kind = mime === 'image/gif' ? 'gif' : mime.startsWith('video/') ? 'video' : 'image';
        if (kind !== 'image' && state.media.length) { toast(getLayer(), 'Please choose up to 4 photos, videos, or GIFs.', true); continue; }
        const m = { kind, url: URL.createObjectURL(f), mediaId: null, progress: 0 };
        state.media.push(m); added = true; render();
        api.uploadFile(f, (pr) => { m.progress = pr; renderMedia(); }).then((id) => { m.mediaId = id; render(); }, (e) => { state.media = state.media.filter((x) => x !== m); render(); toast(getLayer(), e.message || 'Upload failed', true); });
        if (kind !== 'image') break;
      }
      return added;
    }
    fileInput.addEventListener('change', () => {
      const files = [...fileInput.files]; fileInput.value = '';
      addMediaFiles(files);
    });
    const dropTarget = modal || root;
    dropTarget.classList.add('xcc-drop-target');
    const dropOverlay = h('div', { class: 'xcc-drop-overlay', 'aria-hidden': 'true' }, [h('span', { text: 'Drop media to attach' })]);
    dropTarget.append(dropOverlay);
    let dragDepth = 0;
    function hasDraggedFiles(dt) {
      if (!dt) return false;
      if (dt.files && dt.files.length > 0) return true;
      const types = dt.types ? Array.from(dt.types) : [];
      return types.includes('Files') || types.includes('application/x-moz-file');
    }
    dropTarget.addEventListener('dragenter', (e) => {
      if (!hasDraggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      dragDepth++;
      dropTarget.classList.add('xcc-drop-active');
    });
    dropTarget.addEventListener('dragover', (e) => {
      if (!hasDraggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      try { e.dataTransfer.dropEffect = 'copy'; } catch { /* ignore */ }
      dropTarget.classList.add('xcc-drop-active');
    });
    dropTarget.addEventListener('dragleave', (e) => {
      if (dragDepth > 0) dragDepth--;
      if (dragDepth === 0 || (e.relatedTarget && !dropTarget.contains(e.relatedTarget))) {
        dragDepth = 0;
        dropTarget.classList.remove('xcc-drop-active');
      }
    });
    dropTarget.addEventListener('drop', (e) => {
      const dt = e.dataTransfer;
      if (!hasDraggedFiles(dt)) return;
      e.preventDefault();
      e.stopPropagation();
      dragDepth = 0;
      dropTarget.classList.remove('xcc-drop-active');
      let files = dt?.files?.length ? Array.from(dt.files) : [];
      if (!files.length && dt?.items?.length) {
        files = Array.from(dt.items).filter((it) => it.kind === 'file').map((it) => it.getAsFile()).filter(Boolean);
      }
      addMediaFiles(files);
    });
    // ---------- GIF ----------
    let gifPicker = null;
    function openGif() {
      if (gifPicker) { gifPicker.close(); return; }
      emojiPicker?.close();
      locPopover?.close();
      discPopover?.close();
      gifPicker = openGifPicker({
        layer: getLayer(),
        composerEl: modal ? null : root,
        anchor: tGif,
        onClose: () => { gifPicker = null; textarea.focus(); },
        onPick: (g) => {
          state.gif = { ...g, mediaId: null }; render();
          api.attachFoundGif(g).then((id) => { if (state.gif && state.gif.id === g.id) { state.gif.mediaId = id; render(); } }, (e) => { state.gif = null; render(); toast(getLayer(), `Couldn’t add GIF: ${e.message || e}`, true); });
        },
      });
    }
    // ---------- emoji ----------
    let emojiPicker = null;
    function toggleEmoji() {
      if (emojiPicker) { emojiPicker.close(); return; }
      locPopover?.close();
      discPopover?.close();
      gifPicker?.close();
      emojiPicker = openEmojiPicker({ anchor: tEmoji, composerEl: modal ? null : root, layer: getLayer(), onClose: () => { emojiPicker = null; }, onPick: (e) => insertText(e) });
    }
    function insertText(t) {
      const s = textarea.selectionStart ?? textarea.value.length; const en = textarea.selectionEnd ?? s;
      textarea.value = textarea.value.slice(0, s) + t + textarea.value.slice(en);
      textarea.selectionStart = textarea.selectionEnd = s + t.length;
      state.text = textarea.value; render();
    }
    // ---------- sheets (inside the quote modal, or compact centered modal over layer) ----------
    function sheet(title, content, { right, back = true } = {}) {
      const s = h('div', { class: `xcc xcc-sheet${modal ? '' : ' xcc-floating'}`, role: 'dialog', 'aria-modal': 'true' }, [
        title != null ? h('div', { class: 'xcc-sheet-head' }, [back ? h('button', { class: 'xcc-iconbtn', type: 'button', 'aria-label': 'Back', html: icon('arrow-left'), onclick: () => closeSheet() }) : null, h('div', { class: 'xcc-sheet-title', text: title }), right || null]) : null,
        content,
      ]);
      let wrap = null;
      const curDoc = getDoc();
      const curLayer = getLayer();
      const closeSheet = () => {
        curDoc.removeEventListener('keydown', onEsc, true);
        if (wrap) wrap.remove(); else Element.prototype.remove.call(s);
      };
      const onEsc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeSheet(); } };
      s.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') closeSheet(); });
      curDoc.addEventListener('keydown', onEsc, true);
      if (modal) {
        s.remove = closeSheet;
        modal.append(s);
      } else {
        wrap = h('div', { class: 'xcc xcc-sheet-layer' }, [s]);
        wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) closeSheet(); });
        s.remove = closeSheet;
        curLayer.append(wrap);
      }
      return s;
    }
    let discPopover = null;
    function openDisclosure() {
      if (discPopover) { discPopover.close(); return; }
      locPopover?.close();
      emojiPicker?.close();
      let closeDisc = () => {};
      const paid = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Paid partnership', checked: state.disclosure.paid });
      const ai = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Made with AI', checked: state.disclosure.ai });
      const sw = (inp) => h('span', { class: 'xcc-switch' }, [inp, h('span', { class: 'xcc-track' }), h('span', { class: 'xcc-knob' })]);
      const content = h('div', { class: 'xcc-cd' }, [
        h('div', { class: 'xcc-cd-head' }, [
          h('div', { class: 'xcc-cd-title', text: 'Content disclosure' }),
          h('button', { class: 'xcc-textbtn', type: 'button', text: 'Done', onclick: () => { state.disclosure = { paid: paid.checked, ai: ai.checked }; render(); closeDisc(); } }),
        ]),
        h('div', { class: 'xcc-cd-rows' }, [
          h('div', { class: 'xcc-cd-row' }, [h('label', { class: 'xcc-cd-line' }, [h('span', { text: 'Paid partnership' }), sw(paid)]), h('div', { class: 'xcc-cd-desc' }, ['Let others know this post promotes a brand or business. ', h('a', { href: 'https://help.x.com/rules-and-policies/paid-partnerships-policy', target: '_blank', rel: 'noopener', text: 'Learn more' })])]),
          h('div', { class: 'xcc-cd-row' }, [h('label', { class: 'xcc-cd-line' }, [h('span', { text: 'Made with AI' }), sw(ai)]), h('div', { class: 'xcc-cd-desc', text: 'Mark this post as containing synthetically generated content.' })]),
        ]),
      ]);
      if (modal) {
        const s = sheet(null, content);
        closeDisc = () => { s.remove(); discPopover = null; };
        discPopover = { el: s, close: closeDisc };
        return;
      }
      const pop = h('div', { class: 'xcc xcc-cd-popover', role: 'dialog', 'aria-label': 'Content disclosure' }, [content]);
      const curDoc = getDoc();
      const curLayer = getLayer();
      const onDoc = (e) => { if (!pop.contains(e.target) && !tDisc.contains(e.target)) closeDisc(); };
      const onEsc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeDisc(); } };
      closeDisc = () => {
        curDoc.removeEventListener('mousedown', onDoc, true);
        curDoc.removeEventListener('keydown', onEsc, true);
        pop.remove();
        discPopover = null;
      };
      function placeDisc() {
        const lr = curLayer.getBoundingClientRect();
        const cr = root.getBoundingClientRect();
        const W = Math.min(340, Math.max(240, lr.width - 24));
        pop.style.width = W + 'px';
        const H = pop.offsetHeight || 236;
        const GAP = 8;
        let top = cr.top - lr.top - H - GAP;
        if (top < 8) top = Math.max(8, Math.min(lr.height - H - 8, cr.bottom - lr.top + GAP));
        const left = Math.max(8, Math.min(lr.width - W - 8, cr.left - lr.left + (cr.width - W) / 2));
        pop.style.left = left + 'px';
        pop.style.top = top + 'px';
      }
      pop.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') closeDisc(); });
      curLayer.append(pop);
      placeDisc();
      setTimeout(() => curDoc.addEventListener('mousedown', onDoc, true), 0);
      curDoc.addEventListener('keydown', onEsc, true);
      discPopover = { el: pop, close: closeDisc };
    }
    function openDrafts() {
      const list = h('div');
      const tabs = h('div', { class: 'xcc-tabs', role: 'tablist' });
      const empty = () => h('div', { class: 'xcc-empty' }, [h('h2', { text: 'Hold that thought' }), h('p', { text: 'Not ready to post just yet? Save it to your drafts or schedule it for later.' })]);
      const show = async (which) => {
        for (const t of tabs.children) t.classList.toggle('xcc-on', t.dataset.tab === which);
        list?.replaceChildren(h('div', { class: 'xcc-spinner' }));
        try {
          const rows = which === 'drafts' ? await api.fetchDrafts() : await api.fetchScheduled();
          list?.replaceChildren(...(rows.length ? rows.map((r) => {
            const req = r.tweet_create_request || r.post_tweet_request || {};
            const when = r.scheduling_info?.execute_at ? new Date(r.scheduling_info.execute_at * 1000) : null;
            return h('button', { class: 'xcc-draft', type: 'button', onclick: () => { textarea.value = req.status || ''; state.text = textarea.value; state.draftId = which === 'drafts' ? r.rest_id : null; s.remove(); render(); textarea.focus(); } }, [when ? h('small', { text: `Will send on ${when.toLocaleString('en-US')}` }) : null, req.status || '(media)']);
          }) : [empty()]));
        } catch (e) { list?.replaceChildren(h('div', { class: 'xcc-note', text: `Couldn’t load: ${e.message || e}` })); }
      };
      tabs.append(
        h('button', { class: 'xcc-tab', type: 'button', role: 'tab', 'data-tab': 'drafts', onclick: () => show('drafts') }, [h('span', { text: 'Unsent posts' })]),
        h('button', { class: 'xcc-tab', type: 'button', role: 'tab', 'data-tab': 'scheduled', onclick: () => show('scheduled') }, [h('span', { text: 'Scheduled' })]),
      );
      const s = sheet('Drafts', h('div', {}, [tabs, list]), { right: h('button', { class: 'xcc-textbtn', type: 'button', text: 'Edit', hidden: true }) });
      show('drafts');
    }
    function openSchedule() {
      const now = new Date(Date.now() + 3600e3);
      const d = state.scheduleAt || now;
      const sel = (label, opts, val) => {
        const s = h('select', { 'aria-label': label }, opts.map(([v, t]) => h('option', { value: v, selected: String(v) === String(val), text: t })));
        return [h('div', { class: 'xcc-select' }, [h('label', { text: label }), s]), s];
      };
      const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      const [mBox, mSel] = sel('Month', months.map((m, i) => [i, m]), d.getMonth());
      const [dBox, dSel] = sel('Day', Array.from({ length: 31 }, (_, i) => [i + 1, i + 1]), d.getDate());
      const [yBox, ySel] = sel('Year', [0, 1, 2].map((k) => [now.getFullYear() + k, now.getFullYear() + k]), d.getFullYear());
      const hr = d.getHours();
      const [hBox, hSel] = sel('Hour', Array.from({ length: 12 }, (_, i) => [i + 1, i + 1]), ((hr + 11) % 12) + 1);
      const [miBox, miSel] = sel('Minute', Array.from({ length: 60 }, (_, i) => [i, String(i).padStart(2, '0')]), d.getMinutes());
      const [apBox, apSel] = sel('AM/PM', [['AM', 'AM'], ['PM', 'PM']], hr >= 12 ? 'PM' : 'AM');
      const pick = () => { let H = Number(hSel.value) % 12; if (apSel.value === 'PM') H += 12; return new Date(Number(ySel.value), Number(mSel.value), Number(dSel.value), H, Number(miSel.value)); };
      const note = h('div', { class: 'xcc-sched-note' });
      const upd = () => { const p = pick(); note.innerHTML = `${icon('calendar-schedule').replace('<svg', '<svg style="width:16px;height:16px"')}<span>Will send on ${esc(p.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))} at ${esc(p.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }))}</span>`; };
      [mSel, dSel, ySel, hSel, miSel, apSel].forEach((x) => x.addEventListener('change', upd)); upd();
      let s;
      const confirm = h('button', { class: 'xcc-send', type: 'button', text: state.scheduleAt ? 'Update' : 'Confirm', onclick: () => { const p = pick(); if (p.getTime() < Date.now() + 60e3) { toast(getLayer(), 'You can’t schedule a post to send in the past.', true); return; } state.scheduleAt = p; render(); s.remove(); } });
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      s = sheet('Schedule', h('div', { class: 'xcc-sched' }, [
        note,
        h('div', { class: 'xcc-sched-label', text: 'Date' }), h('div', { class: 'xcc-sched-row' }, [mBox, dBox, yBox]),
        h('div', { class: 'xcc-sched-label', text: 'Time' }), h('div', { class: 'xcc-sched-row' }, [hBox, miBox, apBox]),
        h('div', { class: 'xcc-sched-tz' }, ['Time zone', h('b', { text: tz })]),
        state.scheduleAt ? h('button', { class: 'xcc-textbtn', type: 'button', style: 'margin-top:16px;margin-left:-12px', text: 'Clear', onclick: () => { state.scheduleAt = null; render(); s.remove(); } }) : null,
        h('button', { class: 'xcc-textbtn', type: 'button', style: 'margin-top:8px;margin-left:-12px', text: 'Scheduled posts', onclick: () => { s.remove(); openDrafts(); } }),
      ]), { right: confirm });
    }
    function openAudience() {
      const menu = h('div', { class: 'xcc xcc-menu', role: 'menu' }, [
        h('div', { class: 'xcc-menu-head' }, [h('b', { text: 'Who can reply?' }), h('p', { text: 'Choose who can reply to this post. Anyone mentioned can always reply.' })]),
        ...AUDIENCE.map((a) => h('button', { class: 'xcc-menu-item', type: 'button', role: 'menuitem', onclick: () => { state.audience = a; if (a.id) state.scheduleAt = null; render(); close(); } }, [h('span', { class: 'xcc-mi-icon', html: icon(a.icon) }), h('span', { text: a.label }), state.audience === a ? h('span', { class: 'xcc-mi-check', html: icon('checkmark') }) : null])),
      ]);
      const hr = audienceBtn.getBoundingClientRect(); const mr = modal.getBoundingClientRect();
      menu.style.left = `${hr.left - mr.left}px`; menu.style.top = `${hr.bottom - mr.top + modal.scrollTop + 4}px`;
      const curDoc = getDoc();
      modal.append(menu);
      const onDoc = (e) => { if (!menu.contains(e.target)) close(); };
      setTimeout(() => curDoc.addEventListener('mousedown', onDoc, true), 0);
      function close() { curDoc.removeEventListener('mousedown', onDoc, true); menu.remove(); }
    }
    let locPopover = null;
    function makeLocSkeleton() {
      const widths = [68, 50, 78, 55, 60];
      return h('div', { class: 'xcc-loc-skel', 'aria-busy': 'true', 'aria-label': 'Loading locations' },
        widths.map((w) => h('div', { class: 'xcc-loc-skel-bar', style: 'width:' + w + '%' }))
      );
    }
    function openPlaces() {
      if (!state.geoEnabled) return;
      if (locPopover) { locPopover.close(); return; }
      discPopover?.close();
      emojiPicker?.close();
      const input = h('input', { type: 'text', placeholder: 'Search locations', 'aria-label': 'Search locations', autocomplete: 'off', spellcheck: 'false' });
      const list = h('div', { class: 'xcc-loc-list' });
      const pop = h('div', { class: 'xcc xcc-loc-popover', role: 'dialog', 'aria-label': 'Tag location' }, [
        h('div', { class: 'xcc-loc-head' }, [h('div', { class: 'xcc-search', html: icon('search') }, [input])]),
        list,
        ...(state.place ? [
          h('div', { class: 'xcc-loc-sep' }),
          h('button', { class: 'xcc-loc-remove', type: 'button', text: 'Remove location', onclick: () => { state.place = null; render(); close(); } }),
        ] : []),
      ]);
      let reqGen = 0;
      const showPlaces = (res) => {
        const places = (res?.places || []).map((p) => p.place || p);
        list?.replaceChildren(...(places.length ? places.map((p) => h('button', { class: 'xcc-place', type: 'button', onclick: () => { state.place = { id: p.id, full_name: p.full_name, name: p.name, geo_search_request_id: res.geo_search_request_id }; render(); close(); } }, [p.full_name || p.name])) : [h('div', { class: 'xcc-note', text: 'No places found.' })]));
        placePop();
      };
      let tmr;
      input.addEventListener('input', () => {
        clearTimeout(tmr);
        const q = input.value.trim();
        const my = ++reqGen;
        if (!q) {
          const cached = getLocCacheEntry('');
          if (cached) { showPlaces(cached.res); return; }
          list?.replaceChildren(makeLocSkeleton());
          fetchNearbyPlaces(false).then((res) => { if (my === reqGen && pop.isConnected) showPlaces(res); }, () => { if (my === reqGen && pop.isConnected) list?.replaceChildren(h('div', { class: 'xcc-note', text: 'Search for a place to tag.' })); });
          return;
        }
        const hit = getLocCacheEntry(q.toLowerCase());
        if (hit && hit.fresh) { showPlaces(hit.res); return; }
        const nearby = getLocCacheEntry('');
        const needle = q.toLowerCase();
        const localMatches = nearby ? (nearby.res?.places || []).map((p) => p.place || p).filter((p) => (p.full_name || p.name || '').toLowerCase().includes(needle)) : [];
        if (localMatches.length) showPlaces({ places: localMatches, geo_search_request_id: nearby.res.geo_search_request_id });
        else list?.replaceChildren(makeLocSkeleton());
        tmr = setTimeout(() => {
          fetchSearchPlaces(q).then(
            (res) => { if (my === reqGen && pop.isConnected) showPlaces(res); },
            (e) => { if (my === reqGen && pop.isConnected && !localMatches.length) list?.replaceChildren(h('div', { class: 'xcc-note', text: e.message })); }
          );
        }, 120);
      });
      const curDoc = getDoc();
      const curLayer = getLayer();
      const onDoc = (e) => { if (!pop.contains(e.target) && !tGeo.contains(e.target)) close(); };
      const onEsc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
      function close() {
        curDoc.removeEventListener('mousedown', onDoc, true);
        curDoc.removeEventListener('keydown', onEsc, true);
        pop.remove();
        locPopover = null;
      }
      function placePop() {
        const ar = tGeo.getBoundingClientRect();
        const lr = curLayer.getBoundingClientRect();
        const W = Math.min(300, Math.max(240, lr.width - 24));
        const H = Math.max(pop.offsetHeight || 0, 320);
        const GAP = 8;
        const above = ar.top - lr.top >= H + GAP || ar.top - lr.top >= lr.bottom - ar.bottom;
        const top = above ? Math.max(8, ar.top - lr.top - H - GAP) : Math.max(8, Math.min(lr.height - H - 8, ar.bottom - lr.top + GAP));
        const left = Math.max(8, Math.min(lr.width - W - 8, ar.left - lr.left + ar.width / 2 - W / 2));
        pop.style.left = left + 'px';
        pop.style.top = top + 'px';
      }
      pop.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });
      const cachedNearby = getLocCacheEntry('');
      if (cachedNearby) {
        const places = (cachedNearby.res?.places || []).map((p) => p.place || p);
        list?.replaceChildren(...(places.length ? places.map((p) => h('button', { class: 'xcc-place', type: 'button', onclick: () => { state.place = { id: p.id, full_name: p.full_name, name: p.name, geo_search_request_id: cachedNearby.res.geo_search_request_id }; render(); close(); } }, [p.full_name || p.name])) : [h('div', { class: 'xcc-note', text: 'No places found.' })]));
      } else {
        list?.replaceChildren(makeLocSkeleton());
      }
      curLayer.append(pop);
      placePop();
      setTimeout(() => curDoc.addEventListener('mousedown', onDoc, true), 0);
      curDoc.addEventListener('keydown', onEsc, true);
      locPopover = { el: pop, close };
      if (!cachedNearby || !cachedNearby.fresh) {
        const my = ++reqGen;
        if (navigator.geolocation) {
          fetchNearbyPlaces(!!cachedNearby).then(
            (res) => { if (my === reqGen && pop.isConnected && !input.value.trim()) showPlaces(res); },
            () => { if (my === reqGen && pop.isConnected && !cachedNearby && !input.value.trim()) list?.replaceChildren(h('div', { class: 'xcc-note', text: 'Search for a place to tag.' })); }
          );
        } else if (!cachedNearby) {
          list?.replaceChildren();
        }
      }
      input.focus({ preventScroll: true });
    }
    placeTag.addEventListener('click', () => openPlaces());

    // ---------- send ----------
    function payload() {
      const p = {
        text: state.text,
        mediaIds: state.gif ? [state.gif.mediaId] : state.media.map((m) => m.mediaId),
        disclosure: state.disclosure,
        geo: state.place ? { place_id: state.place.id, ...(state.place.geo_search_request_id ? { geo_search_request_id: state.place.geo_search_request_id } : {}) } : null,
        conversationControl: isQuote ? state.audience.id : null,
      };
      if (isQuote) p.attachmentUrl = `https://x.com/${tweet.screenName || 'i'}/status/${tweet.id}`;
      else p.replyTo = tweet.id;
      p.noteTweet = state.premium && weigh(state.text).weightedLength > 280;
      return p;
    }
    async function send() {
      if (sendBtn.disabled) return;
      state.sending = true; render();
      try {
        const p = payload();
        let result;
        if (state.scheduleAt) { result = { scheduledId: await api.schedule(p, state.scheduleAt) }; toast(getLayer(), `Your post will be sent on ${state.scheduleAt.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`); }
        else result = await api.createTweet(p);
        if (state.draftId) api.deleteDraft(state.draftId).catch(() => {});
        o.onPosted?.(result, p);
        if (isQuote) close(); else reset();
      } catch (e) {
        toast(getLayer(), e.message || String(e), true);
      } finally { state.sending = false; if (root.isConnected) render(); }
    }
    sendBtn.addEventListener('click', send);
    function reset() { textarea.value = ''; Object.assign(state, { text: '', media: [], gif: null, disclosure: { paid: false, ai: false }, place: null, scheduleAt: null, draftId: null }); render(); }

    function requestClose() {
      if (!hasContent()) return close();
      const layerP = h('div', { class: 'xcc xcc-prompt-layer' }, [h('div', { class: 'xcc-prompt', role: 'alertdialog' }, [
        h('h3', { text: 'Save post?' }),
        h('p', { text: 'You can save this to send later from your drafts.' }),
        h('button', { class: 'xcc-p-save', type: 'button', text: 'Save', onclick: async () => { try { await api.createDraft(payload()); toast(getLayer(), 'Saved to Drafts'); } catch (e) { toast(getLayer(), e.message, true); } layerP.remove(); close(); } }),
        h('button', { class: 'xcc-p-discard', type: 'button', text: 'Discard', onclick: () => { layerP.remove(); close(); } }),
      ])]);
      (modal || root).append(layerP);
    }
    let editorRO = null;
    function close() { clearTimeout(hlTimer); try { editorRO?.disconnect(); } catch { /* ignore */ } editorRO = null; emojiPicker?.close(); gifPicker?.close(); locPopover?.close(); discPopover?.close(); root.remove(); o.onClose?.(); }

    // ---------- mount ----------
    const mountTo = o.container || document.body;
    mountTo.append(root);
    render();
    // async facts: viewer (avatar + Premium), long-post limit, account geo setting
    (async () => {
      try {
        const v = state.viewer || await api.viewer();
        state.viewer = v;
        if (v?.avatar) setAvatarUrl(v.avatar);
      } catch { /* viewer unavailable: avatar stays empty */ }
      if (state.premium === undefined) { try { state.premium = await canWriteLongPosts(state.viewer); } catch { state.premium = false; } }
      if (state.premium) state.maxLen = await numberFeature('longform_notetweets_max_weighted_character_length', 25000);
      try { state.geoEnabled = await api.geoEnabled(); } catch { state.geoEnabled = cfg.geoEnabled !== false; }
      if (root.isConnected) render();
    })();
    if (typeof ResizeObserver === 'function') { try { let roW = -1; editorRO = new ResizeObserver(() => { const w = editor.clientWidth; if (w === roW) return; roW = w; cachedEditorW = w; if (root.isConnected && textarea.value) autosize(); }); editorRO.observe(editor); } catch { /* ignore */ } }
    if (o.autofocus !== false) setTimeout(() => textarea.focus({ preventScroll: true }), 0);

    return {
      el: root,
      close,
      focus: () => textarea.focus(),
      setText: (t) => { textarea.value = t; state.text = t; render(); },
      getState: () => ({ ...state, weighted: weigh(state.text, limits().max) }),
      openGif, toggleEmoji, openDisclosure, openDrafts, openSchedule, openAudience, openPlaces, send, render,
      _state: state,
    };
  }

  globalThis.XClipComposer = {
    open,
    configure: (c) => { const changedShell = 'shellHtml' in c && c.shellHtml !== cfg.shellHtml; const changedFetch = 'fetch' in c && c.fetch !== cfg.fetch; Object.assign(cfg, c); if (changedShell || changedFetch) { shellP = null; signerP = null; opCache.clear(); api.cachedViewer = null; api.cachedGeoEnabled = undefined; } if ('viewer' in c) api.cachedViewer = c.viewer || null; if ('geoEnabled' in c) api.cachedGeoEnabled = c.geoEnabled; },
    openEmojiPicker, openGifPicker,
    api, weigh, twemojiUrl, OPS, ICONS,
    navigateNative,
    version: '1.0.0',
  };
})();
