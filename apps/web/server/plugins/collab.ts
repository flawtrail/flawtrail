// Live editing listens to the other web servers from the start: the first text opened
// here may be open there. Before the server stops, every open text is written.
export default defineNitroPlugin((nitro) => {
  if (import.meta.prerender) return;
  nitro.h3App.options.websocket = Object.assign({}, nitro.h3App.options.websocket, {
    // By itself the server would first take in a message of 100 MB, and look at it then.
    serverOptions: { maxPayload: mayGrowTo().text },
    // And it would open a connection at every address, for anybody, where nothing ever closes it.
    hooks: { upgrade: onlyCollab },
  });
  collabRooms.start();
  nitro.hooks.hook("close", async () => {
    await collabRooms.stop().catch((e) => console.error("[collab] could not save everything before stopping", e));
  });
});
