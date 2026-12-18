// The page's one script: the game, or a debug scene of its own that boots none of the game:
// ?lineup (the model lineup) or ?stylescene (the B1 room bench).
const q = new URLSearchParams(location.search);
if (q.has('lineup')) {
  const { runLineup } = await import('./lineup');
  await runLineup();
} else if (q.has('stylescene')) {
  await import('./stylescene/run');
} else {
  await import('./main');
}
export {};
