// More Settings for Reddit - turns the request rules (rules/*.json) on and off to match the settings.
globalThis.browser ??= chrome;

const RULESETS = {
  images: (s) => s.openImagesDirect,
  fullsize: (s) => s.openImagesDirect && s.fullSizeImages,
};

async function sync() {
  const s = await browser.storage.local.get(MSR_DEFAULTS);
  const on = s.enabled !== false;
  const enableRulesetIds = [];
  const disableRulesetIds = [];
  for (const [id, want] of Object.entries(RULESETS)) (on && want(s) ? enableRulesetIds : disableRulesetIds).push(id);
  try {
    await browser.declarativeNetRequest.updateEnabledRulesets({ enableRulesetIds, disableRulesetIds });
  } catch (e) {
    console.warn('More Settings for Reddit: could not update rules', e);
  }
}

browser.runtime.onStartup.addListener(sync);
browser.runtime.onInstalled.addListener(sync);
browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (['enabled', 'openImagesDirect', 'fullSizeImages'].some((k) => k in changes)) sync();
});
