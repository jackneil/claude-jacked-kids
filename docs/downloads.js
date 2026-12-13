// Offer only published desktop installers from this project's latest stable release.
const repo = "jackneil/claude-jacked-kids";
const installers = [
  ["windows", "Jacked-Kids-Setup.exe", "Windows x64"],
  ["mac", "Jacked-Kids-Mac.dmg", "Apple silicon"]
];

async function checkDownloads() {
  const status = document.getElementById("availability");
  const stop = new AbortController();
  const timeout = setTimeout(() => stop.abort(), 6000);
  try {
    const response = await fetch("https://api.github.com/repos/" + repo + "/releases/latest", {
      credentials: "omit", referrerPolicy: "no-referrer", signal: stop.signal
    });
    if (response.status === 404) {
      status.textContent = "Desktop installers are coming soon. You can set up a project from source below.";
      return;
    }
    if (!response.ok) throw new Error("No release information");
    const release = await response.json();
    if (release.draft || release.prerelease || !Array.isArray(release.assets)) {
      throw new Error("No stable release");
    }
    const missing = [];
    for (const [id, filename, system] of installers) {
      const asset = release.assets.find(item => item.name === filename && item.state === "uploaded" && item.size > 0);
      if (!asset) {
        missing.push(system);
        continue;
      }
      const link = document.getElementById(id);
      link.href = "https://github.com/" + repo + "/releases/latest/download/" + filename;
      link.hidden = false;
    }
    status.textContent = missing.length
      ? "No installer available for " + missing.join(" or ") + " in this release."
      : "Choose your computer to download the installer.";
  } catch {
    status.textContent = "Couldn’t check downloads. Visit GitHub or use a local copy of the source files.";
  } finally {
    clearTimeout(timeout);
  }
}

checkDownloads();
