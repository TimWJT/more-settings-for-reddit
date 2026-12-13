// Chrome names the extension API `chrome`, Firefox `browser`; both return promises in MV3.
globalThis.browser ??= chrome;

// Default settings, shared by background.js, content.js and popup.js.
const MSR_DEFAULTS = {
  // Power button: false turns the whole add-on off
  enabled: true,
  // Video
  speedKeys: true,
  videoKeys: true,         // J / K / L and ← → like YouTube, on the video under the mouse or one playing
  maxSpeed: 3,
  speedStep: 0.25,
  speedOverlay: true,
  rememberSpeed: true,
  lastSpeed: 1,
  // Clean up
  hideAds: true,
  hideNags: true,
  hideGames: true,
  hideNews: false,
  hideTrending: false,
  hideAnswers: false,
  hideRelated: false,
  hideCommunityRecs: false,
  hideAwards: true,
  hideJoin: false,
  hideChat: false,
  hideHomeFeed: false,
  hideRecentPosts: true,   // "Recent posts" box on the right
  centerFeed: true,        // feed in the middle when the right column is empty
  // Clean up: top bar
  hideCreate: true,
  hideInbox: true,
  hideAdvertise: true,
  // Clean up: left menu and page footer
  foldRight: true,         // community column tucked off the right edge; hover or click to see it
  foldMenu: true,          // left menu starts folded (Reddit's own fold)
  hideExplore: true,
  hideCommunities: true,    // your Communities list (Recent stays)
  hideStartCommunity: true,
  hideCustomFeed: true,
  hideRedditLinks: true,   // About Reddit, Advertise, Developer Platform, Reddit Pro, Help, Blog, Careers, Press
  hideBestOf: true,
  hideLegal: true,         // Reddit Rules, Privacy Policy, User Agreement, Accessibility, OSA Information, (c) line
  // Clean up: post pages
  hideModRecruit: true,    // "Help lead our community - Apply to be a moderator"
  // Reading
  postZoom: 100,           // % size of posts and comments
  threadColors: true,
  collapseAutoMod: false,
  nextCommentKey: true,    // Enter jumps to the next comment on a post page
  uncroppedImages: true,
  openImagesDirect: true,
  fullSizeImages: true,
  rememberFeedSort: true,
  feedSort: '',            // '', hot, new, top, rising, controversial
  commentSort: '',         // '', confidence, top, new, controversial, old, qa
  // Blocking: each list has its own switch
  blockSubs: true,
  blockedSubs: [],
  blockUsers: true,
  blockedUsers: [],
  blockWords: true,
  blockedWords: [],
  // Speed-ups
  skipOffscreen: true,
  noAnimations: true,
};
