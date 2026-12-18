// The page's one script: the game, or (?lineup) the model lineup, which is a debug scene of its own and boots none of the game.
if (new URLSearchParams(location.search).has('lineup')) {
  const { runLineup } = await import('./lineup');
  await runLineup();
} else {
  await import('./main');
}
export {};
