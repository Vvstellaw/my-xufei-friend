export function tunnelOrigin(output){
  // Ignore banner links to the service's administration and documentation.
  const clean=output.replace(/\x1b\[[0-9;]*m/g,'');
  const matches=[...clean.matchAll(/https:\/\/(?:[a-z0-9-]+(?:\.app)?\.lhr\.life|(?!admin\.|www\.|docs\.)[a-z0-9-]+\.localhost\.run)\b/g)];
  return matches.at(-1)?.[0]||null;
}
