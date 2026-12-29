/** npm and VS Code show a README without the repository around it, so its links and pictures say where that is. `directory` is the folder that the README is in. */
export function onGitHub(readme, { url, directory }) {
  const base = `${url.replace(/^git\+/, "").replace(/\.git$/, "")}/`;
  return readme.replace(/(!?)(\[[^\]]*\]\()(?![a-z]+:|#)([^)\s]+)/g, (_all, picture, text, to) => `${picture}${text}${new URL(`${picture ? "raw" : "blob"}/HEAD/${directory}/${to}`, base).href}`);
}
