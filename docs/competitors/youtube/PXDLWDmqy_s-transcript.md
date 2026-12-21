# OpenCode 2.0 Does Everything. Is That a Problem?

- **Video ID:** `PXDLWDmqy_s`
- **URL:** https://www.youtube.com/watch?v=PXDLWDmqy_s
- **Duration:** 12:30 (750s)
- **Language:** en

---

[00:00] The most popular open source coding agent is back. I mean, it never went anywhere. Back and paradigm announcing 2.0, and it's crazier than ever. Not only it matches everything else the alternatives have, but there's more. Side chats, a mini launcher, background runners, automations, it can now create visuals, and there's even this. I'm feeling like a kid in a candy shop. Easy to see why I fell in love with it in the

[00:24] first place, and why almost a million other users around the world did too. But is more always better? Is it capable enough to do the work while staying lean and powerful, or is it just bloat? Well, you can't expect me to call BS here, but we're definitely looking into everything

[00:40] that's new to see whether OpenCode is your next great choice. As always, you can comment new week, new best tool and sub. Let's go.

[00:54] A new homepage, at least for me, for one of the most, if not the most popular open source coding agent, if you judge by stars. And the project readme welcomes you with a window you can't mistake, a native app, which is no longer on Electron. Congrats, team OpenCode. But what's even more impressive is that this thing now runs on their own homegrown Rust based, because of course, super popular UI library, GPU rendering, cross

[01:19] platform, and all the bells and whistles. Anyway, a quick upgrade and 2.5 is ready to go. After a quick re-auth with Codex, I learned about the first cool and genius update, where I can now see a generated session description in the tabs header. Another nice surprise was this search confirmation, letting OpenCode pick up public information from AI dedicated search engines. And there we have 61 tokens well spent. Now, while we're at

[01:46] it, let's admire Rex's OpenCode icon, noting both the agent as well as the session name on top, which is way more useful than my pie sessions on the side, if I'm allowed to be nitpicky. So I I ahead and updated the latest OpenAI model my config JSON. Now, one of the features I did not expect and I was excited to try out was background runners, where I can now ask OpenCode to send something to the back, living my foreground. Interestingly, it logs the

[02:13] run in the background with nothing else, and I think this little icon here is supposed to help me track the fact that we have hidden processes in the background. While it's running under the hood, allow me to introduce or well, reintroduce the backend service. OpenCode runs a backend with attachable clients and the per command helps with plumbing, kind of. I'll tell you the story of how I got hacked exposing a different process through yet another

[02:38] anomalies app, 100% my fault. It's a great story, but it'll come with its own video. For now, I'll just say this. You want to be extremely cautious with these publicly accessible links, even if they have a seemingly very complicated unguessable string sequence. Let's safely access it from localhost and what do you know, OpenCode in the browser. You know what? Better than the OpenCode twee, a cool list of recent sessions

[03:01] with indications of new messages if any exists, as well as projects, automations, and other settings, all from your browser. I can pick an old productive session, which by the way, remembers the model used to and a bunch of useful metadata on the side. We can extend the use with additional tabs and OpenCode browser in your browser, if you will. Back to the background command. There's a log of what was actually sent and

[03:25] saying it's finished. Now, let's expand the idea. I can send a bunch of agents doing things in parallel, like reading the app log and maybe other files tracking errors, then telling their parent to monitor Git to make sure nothing gets tampered with. Now, me being the smart person I am, I forgot to actually provide these logs to see something meaningful. So, apologies for the next move, but we'll run it on a synthetic files. Now, we get a

[03:49] nicely color coded output with results asked from both processes and a status. Another cool and very underrated option is this by the way slash command, where you can get a pop up to get answers to dumb questions instead of having fork a session or follow your context window. You get your answer with a side pop-up allowing you to quickly copy the response or just kill it and go back to work. So, we have background runners. We

[04:13] have the ability to send them, a few cool baked-in additions making the workflow nicer. Here's a real powerful one, automations. Now, before I dive in, the idea is simple. Let your agent run tasks on a schedule or react to live events. You can obviously set a cron, but also respond to a speed trigger or a CID for you, and there are other custom options. Now, this opens a new world of options. You can turn open code to an antivirus or malware

[04:40] automated scanner or just pull Git changes and analyze changes or monitor them and report where things stand, literally turning this Dewey into your own control center. So, create an automation to check logs, make it run a minute from now, and I've been way too explicit here. Obviously, you can freestyle it, but I thought an actual command would produce consistent results for a cron job. Automation created. It has an ID, alt

[05:03] prefix, and a timestamp for its next run. Moving back to our web UI, log check is now part of the automation list. I can run, pause, the read logs and watch it right from the dashboard. There's our logs, the initiating session, and the output. The entire lifecycle can be managed from the agent using prompts, of course. We spent the last couple of years optimizing pretty much everything about how we generate

[05:27] code. Models, tool use, context management, running multiple agents in parallel. But just because we're creating code faster, doesn't necessarily mean we're reviewing it any faster. And that's where today's sponsor, Dash Zero, comes in. Dash Zero is an open telemetry native observability platform, and they've just introduced something called AutoMerge. The idea is simple. Instead of manually approving every single pull request, you

[05:49] define a set of criteria that changes need to meet before they can automatically get approved. AutoMerge integrates directly with GitHub, evaluates things like scope of the change, its potential impact, and the quality of the tests, and posts a scoreboard explaining its decision directly on the pull request. You can also protect specific parts of the codebase like database migrations or authentication logic, so those changes

[06:10] always require human review. What's particularly interesting is that you can start in dry run mode where automerge doesn't actually approve anything. Instead, it evaluates pull requests and measures how often its decisions agree with human reviewers. This way, you can gradually give it more autonomy based on actual results. You can try Dash Zero 14

[06:27] days for free, no credit card required, through the link in the description. Massive thank you to Dash Zero for supporting the channel by sponsoring this video. The other new added feature, which I personally like, although I'm sure how it really does the job, is the goal. Goal mode keeps an OC session working towards a goal until a progress review confirms the objective is met. At least that's what the docs say. What

[06:51] you get here in free language is an autonomous agent loop. Okay, this sounded way too complex. So, you set a target and the system iterates until it decides the agent is actually done, like migrating the project from Angular to React. Yeah, yeah, I said it. An agent would typically, you know, do stuff and then go idle. Open code now has an internal loop that picks up agent processes and reruns a review call judging whether the goal was met or no.

[07:17] The verdict can be either paused, blocked, continue, or done, which is the one we actually care about. And yeah, there are safeguards with 50 rounds and 30 minutes timeouts and a max of 4,000 characters for the objective. The implementation is pretty interesting if you want to dig deep, but the feature is extremely useful. We can run a simple goal and the UI will indicate that on the bottom while it's working towards

[07:41] our objective. And you'll see the status updates on the bottom as well. In this instance, objective was met fairly quickly. A goal can be resumed, well, if it was paused, as mentioned earlier, from the commands. Another extremely useful option, although not specifically a 2.0 one, predates it quite a lot to be honest, and somehow I missed it, is the diff reviewer. Grab any change, run diff, and you have a beautiful review session in

[08:06] front of you with syntax and colors, file tree and shortcuts to boot. I think I reviewed a lot of code review terminal utilities on this channel, and this one is lean and super nice. Not my first choice, but if it's right there in the agent, why not? You can move around

[08:22] with Vim motions, split changes, diff, get the source, collapse and expand. Again, mostly reading, but makes it easy to see what horror your agent just gave birth to. In the UI itself, there's update statistics with a GitHub like Artem, which mine, sorry, but I adopted Pi earlier last year. One of, if not the favorite feature of mine from the 2.0 release is OpenCode Mini. Why? Well, just like my other leaner and meaner agent I've mentioned a

[08:51] bunch of times, OC Mini will give you an inline agent ready to roll version path prompt mine and its mode. That's pretty much it. Look at this thing and tell me you're not in love. And if you're not impressed by a small inline prompt, check this one out. Yes, I'm reaching for my phone and yes, this is OpenCode in the App Store. OpenCode has a mobile client on you, suggesting pair with the same remote switch and then scanning a pairing code. There's my

[09:17] screen with the QR printed in the terminal. My phone picked it up and check this out. An OpenCode session ready to roll with common paths and the other known projects. How cool is that? Easy to communicate, easy to operate. And the back end is my machine while I'm away from my desk. Now, granted, I've shown pretty much the exact same thing with Rex just a few weeks back. You get a mobile app, tailscale tunnel and a full control. So I can get

[09:44] OpenCode through Rex as well. But then again, not a native option. I have full desktop condensed into a phone screen here and it's working, but not as nice. I guess your mileage may vary. Now, the last feature, and yeah, I saved the best for last, is image generation. Introduced alongside the go mode we covered earlier, image generate is an experimental yet built-in utility for image generation and editing. And wait

[10:11] till you see what it's created. You'd want your experimental image generate with a model added to your config. I added GPT, thinking my subscription is enough, just like the OpenCode chat. Okay, token expired. Strange. Not sure why, but I re-authenticated and we're back in business. Now, do I have access to the tool? Sure. Generating a video as well. Thank you, OpenAI, for advertising an even bigger token dumpster. A

[10:37] simple request seems to go through, but my image generation API key has expired. What? I mean, not only I never had one, I have a subscription. Let's get a key then. Now it's running. Image generation gets an indication in chat and aha, not a great effort, but it's something. So I thought, wait a minute. The problem is that I have an API key and it's expired and that's probably defaulting there. So let's just remove the old one. Right, let's

[11:06] redesign something from scratch like my ultimate studio. It definitely started by shooting a mountain of text, asking me to spend 50k, which I never asked for. But get this. What the hell is that? A map with overflowing text. Oh yeah, it also tried to actually do the task, but it doesn't have an API key. Okay, okay. Key in, image create, studio visualize. Not bad. Not sure who, what, or why would you want a camera mounted two feet from the

[11:36] ceiling pointed at the wrong direction, but all in all, pretty cute. And since we are using a coding agent, how about we turn this into a 3D model that we can walk around through in the browser? Should be beautiful. So I asked, and would you take a look at Okay, never mind. Doom level graphics. Nice try though. Right. OpenCode, full of surprises. I mean, the mini launcher, code mode, background runners, side

[12:00] chats, and lots of cool features, making this quite understandably why it's the most popular one out there. Am I back? Not quite. I'm still a huge fan of Pi, mainly because it doesn't have most of these. I mean, sure, I like to have the lighter too, but I'm pretty sure I'll find extensions. Will open code win me back? Time will tell, but they're definitely doing something right, more than right. In the meantime, I do suggest you check

[12:23] out this video next with Pi's new features announced just recently. Thank you for watching. I'll see you in the next one.
