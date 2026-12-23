# Ryan Builds

A small 3D city in the browser, where my 26 Claude Code agents each have a callsign, a tower and one job.

The agents are grouped into 8 districts, with Core in the middle. All project, district and agent names here are code names. The projects are at an early stage: Project Ember is a prototype that hasn't launched, Project Juno is in early build, and Project Babel is an early starter kit whose translations are still community drafts.

## The one rule

They draft and advise, and a human decides. None of the agents sends messages, spends money or publishes anything.

The movement in the city is decoration. The agents only work when I ask them to, inside Claude Code. They aren't busy in the background.

## Using the page

- **Drag** to turn the city.
- **Click a tower** to see that agent's role, focus and status.
- **Scroll** for the directory of districts and agents.
- **Pause motion** with the button. If your device is set to reduce motion, the page respects that.
- **Use the keyboard** through the directory, which lists every agent.
- **No WebGL?** A picture of the city shows instead, with a note on how to turn 3D on. The directory still works.

There is no backend, no analytics, no build step and no library. The only outside request is for fonts, from Google Fonts.

## Fork it

1. Fork this repo on GitHub, or download it as a zip.
2. Edit `agents.json` with your own districts and agents. Keep private details out, because the file is public.
3. In your repo, go to Settings → Pages, choose **Deploy from a branch**, pick `main` and `/ (root)`, and save.

To preview it on your own computer, run this in the project folder and open http://localhost:8000:

```
python3 -m http.server 8000
```

Opening `index.html` directly won't work, because browsers block it from loading the data file.

## `agents.json`

```json
{
  "site": {
    "statusUpdated": "Jan 1, 2027",
    "repoUrl": "https://github.com/you/your-city"
  },
  "departments": [
    { "id": "core", "name": "Core", "hub": true, "blurb": "What this district does." },
    { "id": "forge", "name": "Forge", "blurb": "What this district does." }
  ],
  "agents": [
    {
      "id": "quill",
      "name": "Quill",
      "role": "Copywriter",
      "department": "forge",
      "focus": "The one job this agent has.",
      "status": { "doing": "Optional.", "next": "Optional.", "done": "Optional." }
    }
  ]
}
```

- Each entry in `departments` is a district. Exactly one needs `"hub": true`, and it sits in the centre.
- There is room for 8 districts: the hub and 7 others, with up to 6 agents in each of the others.
- The site name, page title and links at the top are in `index.html`, so change those there.
- An agent's `department` must match a district's `id`.
- Leave out `doing`, `next` or `done` if it isn't true right now, and change `statusUpdated` when you edit them.

## Check it

```
node scripts/check-agents.mjs
```

This checks the districts and agents, looks for contact details and keys that shouldn't be public, and makes sure `city.js` and `app.js` parse. GitHub runs the same check on every push.

## A note on honesty

Nothing on this page is a metric. There are no task counts, hours saved or performance figures, because I don't have real ones to show. The status lines are true as of the date shown. If you fork it, please keep what your city says true too.

## Licence

MIT. See [LICENSE](LICENSE).
