/** @typedef {{ from: string, to: string, text?: string }} AssistStep */

export function assistFirstInitialId(sounds) {
  return sounds.find((sound) => sound.kind === 'initial')?.id || sounds[0]?.id || null;
}

export function assistStepFrames(steps, overlay, stepIndex, soundId, swabPlace = null) {
  if (stepIndex != null && !steps[stepIndex]) stepIndex = null;
  const picked = stepIndex == null ? steps : [steps[stepIndex]];
  const frames = [];
  picked.forEach((step, offset) => {
    const index = stepIndex == null ? offset : stepIndex;
    frames.push({ pose: step.from, overlay, soundId, swabPlace, step: index });
    if (step.to && step.to !== step.from) frames.push({ pose: step.to, overlay, soundId, swabPlace, step: index });
  });
  return frames;
}

export function assistFilterSounds(sounds, preset) {
  if (!preset?.sounds?.length) return [...sounds];
  const wanted = new Set(preset.sounds);
  return sounds.filter((sound) => wanted.has(sound.id));
}

export function assistFocusTrickIndex(entry, preset, soundId) {
  const tricks = entry?.tricks || [];
  const focusId = preset?.focusTrickIds?.[soundId];
  if (!focusId) return 0;
  const index = tricks.findIndex((trick) => trick.id === focusId);
  return index >= 0 ? index : 0;
}

export function assistTrickOverlay(trick, tool = 'depressor') {
  if (trick?.toolChoices?.includes(tool)) return tool === 'swab' ? 'swab' : tool;
  return trick?.overlay || 'none';
}

export function assistTrickSwabPlace(trick, tool = 'depressor') {
  if (trick?.toolChoices && tool === 'swab') return 'tip';
  return trick?.swabPlace || null;
}

export function assistFadingGuideForTrick(assist, trick) {
  if (!trick) return null;
  if (trick.toolChoices) return assist?.fadingGuides?.['tip-hold'] || null;
  if (trick.overlay === 'swab') return assist?.fadingGuides?.swab || null;
  return null;
}

export function assistCollectedAudioIds(assist) {
  const ids = new Set();
  for (const entry of Object.values(assist?.sounds || {})) {
    for (const syllableId of entry.starterSyllables || []) ids.add(syllableId);
    for (const trick of entry.tricks || []) {
      if (trick.contrastAudio?.from) ids.add(trick.contrastAudio.from);
      if (trick.contrastAudio?.to) ids.add(trick.contrastAudio.to);
    }
  }
  return [...ids];
}
