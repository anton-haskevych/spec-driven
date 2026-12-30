// What a command needs to know of the board before it runs.
// `none`: nothing, or it asks for itself. `hub`: what this computer heard last. Its answer doesn't wait, and a look at GitHub
// starts behind it. That is enough to show something and to save a change. `fresh`: what GitHub says now, because it starts,
// takes, ships or pushes something by it.
export type BoardNeed = "none" | "hub" | "fresh";
