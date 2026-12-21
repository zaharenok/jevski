# This Lets You Run ChatGPT Skydive With ANY Model

- **Video ID:** `nuDQ-xR0nLY`
- **URL:** https://www.youtube.com/watch?v=nuDQ-xR0nLY
- **Duration:** 15:07 (907s)
- **Language:** en

---

[00:00] Within 12 hours of OpenAI releasing Skydive, open source versions started popping up all over GitHub. So I took the best ideas from those repos, married them with a Jarvis-like assistant that I built, and put Google's new Decision Model 2 in charge of clicking. If you don't know what that is, that's Google's take on Jev, and it's one of the secret ingredients that lets us get a Skydive level experience without a Skydive level

[00:19] bill. And I ended up calling this combination Hover. And unlike Skydive right now, you can actually talk to it back and forth. It can call tools, maintain memory, and it can even do deep research. You can use live two-way audio from Gemini Live or Fish Audio, and even bring your own subscriptions to the tools you already pay for, so you can control the intelligence. So in this video, I'm not just going to show you what it can do

[00:37] and how I put it together. I'm also going to give you the whole thing away for free so you can build on it and make it your own. But before we dive in, here's a quick preview of what's possible. Open all the top headlines in new tabs. Opened five headlines in separate tabs. Great. Save this workflow as TechCrunch top headlines. Workflow saved. Great. Close all the tabs now. Just a moment here. Generate an infographic in Studio

[00:59] explaining how OpenAI Skydive actually works. Give me just a sec. Your image is ready in Studio. Okay. Can you make it look a little bit warmer? Use the actual adjustments in the Studio. Hang on just a moment. Warmed it up a bit with the Studio's warmth adjustment. Okay. Could you do some research now on some open source alternatives to Skydive that we can take a look at? Two open source alternatives to OpenAI Skydive are OpenSky and FreeFall.

[01:25] FreeFall focuses on voice-driven computer control on the Mac. Okay. Could you switch to my cloned voice? Fish voice switched and saved as default. Tell me a quick story, my friend. Sure. Here's a quick one. A little robot lived in a workshop full of half-finished inventions. Okay. Never mind. Never mind. Can you just open your Studio again and generate one more infographic of an OpenAI driven Jarvis? Give me just a sec. Your image is ready

[01:50] in Studio. So the big picture is this. Hover looks and feels pretty close to what you've seen in Skydive, except we built in some core differences. So if we bring up the toolbar, you'll see right here that we can switch model. We can look at prior

[02:01] chat history. We can go and actually open up a full console. So if we close up from here and do open console, you could see that you can swap whatever subscription you want. So you could bring in your Claude subscription to drive it, your OpenAI subscription, any other compatible APIs, and I even made it so you can run it locally. And you can even initiate the conversations from this tab, switch from Fish Audio to any

[02:21] version of Gemini Live. And then in terms of the actual request, you can send it in YOLO mode or safety mode. If it's in YOLO mode, it won't constantly push back on you, very similar to what the underlying Terra model for Skydive constantly does. And

[02:34] if you want to remove a lot of the guardrails, you can even run this with an uncensored model. If you want to swap out the decision model or bring in any other subscription or control all the desktop access at a very granular level that you can't do with something like Skydive, then you can do it here. So for example, if you have an incognito window, unlike Skydive, you can make sure that this can't see anything that's

[02:53] on there. And like you saw in the demo, you have a studio where if you have a Google subscription, for example, you can allocate some of your credits towards generating free images with Nano Banana. And on top of that, there's one more thing I want to show you. The major issue with Skydive, outside of the cost and the need to upgrade your plan just to use it, is this. When it completes a task for you, there's no real memory on

[03:12] how it did it. So every single time you make a request, it'll have to go through that entire process from A to Z, meaning you're spending the same tokens and time to accomplish the exact same task. Once you do a similar task a couple times, Hover offers to save it. All you have to say is remember how you did that, and it will keep a distilled version of that workflow, basically a cheat sheet blueprint of every step that finally

[03:32] worked. So the next time you ask for something similar, it will recognize it very similar to how AI models recognize skills, so you spend less time to get to the exact same result. So with that out of the way, let me pop the hood and show you how these different pieces talk to each other, starting with how I was able to get the clicking to run so fast without having OpenAI's special Terra model. So most AI models write or

[03:51] generate anything like text, video, or images. You ask a question and they type out one word or one token at a time, and this is the slow part of the process. A decision model never actually writes a word. It just looks at all the options you give it and picks the right one in a single pass. When Jeff came out, it was only text-based. Then OpenAI's decision API came out and it was text and images. Google's new decision 2 model

[04:13] understands images, text, video, and even things like PDFs. So it can not only look at this screen, but also be able to look at any videos running on screen. And since it never writes anything, not only is it very cheap, but it's extremely fast, getting clocked to around 150 milliseconds per average request. And the cost is just 10 cents per million tokens. So instead of streaming a live video feed to a model like Terra, we're actually cheat coding

[04:36] the process by looking at only the things that matter on screen. So Hover can afford to double check every single click. So when you send a request, just like Skydive, it will scan your screen and look at all the buttons you have locally and decide what the natural next step is while hiding its floating bar. Then it asks the decision 2 model five core questions. It looks for what button or element on screen matches what you're

[04:57] looking for and whether clicking it would spend money or delete your files. And you can bake in more safeguards if you want. Then to prevent things like prompt injection, it checks your page to see if there's anything on page that's trying to trick the AI and whether the last step worked. And on top of that, it

[05:11] quickly scores whether or not there's a clear target on screen or if it's looking at the wrong display. And if you want to use a local model, I'm not telling you this is going to be amazing and incredible, but with this decision model, it will give it an extra boost in performance that it might not have otherwise. Your main model only wakes up when Hover needs a bigger plan or a written answer, so you don't burn your

[05:29] subscription on every single click like you would with Skydive. And for research, if you don't already pay for something like Gemini Deep Research, you can use Firecrawl, which is basically a super scraper on steroids with access to exclusive datasets as well. So instead of forcing something like Skydive to click through a bunch of cookie banners and burning your tokens in the process, it pulls clean pages straight to your

[05:48] research tab. And these are all fairly inexpensive services and you can swap them out for whatever you want. I just use them because I've used them for a very long time. And any guardrails are built into the app itself. If I move my mouse or type, Hover pauses. If I hit escape twice, then everything stops. Now the last piece of this system is the voice component. Right now you can only communicate with Skyvern by just using

[06:07] text prompts back and forth. This is not really the immersive Jarvis-like experience that they were advertising. And I wanted the back and forth feel with the ability to also use tools interchangeably extremely quickly. If you want to go model agnostic, then the one that I recommend using is the Fish Audio Live 3 model, which is a full

[06:24] duplex model, meaning it actually listens while it's speaking. So it handles things like interruptions and mid-sentence corrections as if you're on an actual phone call. And it works no matter what stack you're operating behind the scenes. And because you want an audio model to keep up with the pace of our decision model, Live 3 clocks in at around 186 milliseconds, so just slightly above the Decision 2 API. And when the thing you're talking to is

[06:45] clicking around your computer, you're going to feel the need more than usual to cut it off and redirect and pivot its direction. So you wouldn't want a text to speech model. You would want a real time model that allows that back and forth in real time. So when you send a voice prompt, Hover will connect that straight to your private agent called your Fish agent. Now, I showed you a small snippet in the intro, but let me

[07:04] show you how it handles a live messy conversation right now. Hey, can you hear me okay? Yes, I can hear you. Can you list out the top five repos that have been open sourced versions of Skyvern in the past four days? Let me check the latest repositories. I found two open source alternatives to OpenAI Skyvern, Open Sky and Free Fall, but I couldn't verify their release dates or rank five repositories from the past four days.

[07:30] Okay, can you go back to the Grok screen? I'll bring the Grok screen back. Yeah, can you go to the Grok chat rather and then actually type a prompt looking for the top use cases from using Skyvern that we can try to use and make our product better? I'll open Grok and enter that prompt. Okay, and while that's running, queue up another prompt to ask for it to break it down in Eli 5 simple syntax responses. I couldn't enter the prompt because the

[07:57] Yeah, you can. Yes, you can. You absolutely can. Okay. I'm still waiting for the Grok task to finish. You can send it though. It'll just queue it up. I'll send the follow up now. I but I couldn't verify whether it queued. No, you're good. This is a big response. Can you just TL;DR the response here? I don't feel like reading it. Grok suggests using Skydive to teach users, test onboarding, automate repetitive work, and control the

[08:23] product. All right. And if you want to customize the voice, you can either create your own clone of your existing voice or customize and build a net new one. And my version of a cloned voice is the exact same one that we use on some of my faceless Instagram

[08:36] videos. And a couple of them have done really well, and people don't even know that it's not even me. To train it, all you have to do is upload a few samples of yourself. And obviously, the more samples you upload, the better it will fine-tune itself. In my case, I literally downloaded 10 YouTube videos of myself and uploaded them, and that's all I had to do to create a single model with a new ID that I could call on using

[08:55] the real-time model. Now, you can use whatever you want, especially if you already pay for a subscription where you get real-time audio. But if you want to give Fish Audio a try, you get $5 you can use completely for free to see if it's a fit with whatever you're building. And if you pop on their website, the first thing you'll see is that Fish Agent is 50% off through December 31st. So this comes down to around 3 and 1/2 cents per minute. Now

[09:14] that you've seen the full system, I want to walk you through the strategy behind it, especially as we go into 2027, where all of us will be increasingly able to reverse engineer whatever we want. So in this world we're going into, there's barely any moat left for software. So whenever I start a build like this, I'll typically wait one to two days to see what open source vibe-coded versions pop up, and how can I feed something like

[09:34] the original demo from OpenAI into something like Claude, Codex, or Gemini, or all three? Come up with a plan, then feed it all the open source repos so far and build on them. And this is really the mindset that will help you reverse engineer this, build on mine, and basically bring in anything else that you see on the

[09:52] market to build your own version that works perfectly for you and your needs. And if you run a basic Grok search for what people are feeling or what people are wanting in terms of additional features, one of them for Skydive, for example, was Windows and Linux support. And I think they dropped Windows support yesterday, so Linux is outstanding. So all you'd have to do is just bake that into your plan, and then you can take

[10:12] your open source build or your reverse engineered build and put it together in a way that someone else can consume it. So in this specific case, I had Grok go through six open source repos and start to cherry pick all the useful features to my overall build. This makes it way easier to learn from other people's vision. Once you create the overall

[10:28] plan, it all comes down to stitching together all the pieces you need modularly, meaning in a way that's easy to attach, detach, and swap in any other service. So, when it comes to allowing you to bring your own subscriptions so you don't pay extra in API costs, all you'd have to do is have your Claude, Codex, or Gemini go and take a look at an app like T3 Code or Orca IDE, and they would show you how you can bring in

[10:49] providers through their CLIs so you can use your Claude subscription, your Codex subscriptions, and your antigravity in a safe manner. Then for a certain ecosystem, you want to see how deep you can go. So like I said before, if you're on a Google plan and you're on an Ultra plan, then you get a series of cloud credits, I think around $40 on the $100 plan and more on the higher tier. You can then allocate those tokens to then

[11:11] use something like Gemini Live if you're on that stack. But if you're not on that stack, I wanted to provide an alternative. And to wire in each service from Fish Audio to Firecrawl to anything else I've mentioned, all I would do is point your AI to the docs of whatever service it is and tell it to bring it in and how to bring it all together and basically allow it to join the audio with all the other tools at its disposal so you can

[11:31] do the same thing via typing as you can do with your voice. And one big flaw with SkyDive is that people have been using it to do tasks that are actually easier to use with a CLI or an MCP. So when it comes to something like deep research, the reason why I'm using Firecrawl is it's quick, it's fast, and it has access to open data sets. So if you're looking for something like flight information, you don't want to go and

[11:51] spend your tokens to go click on the Google Flights page. You want to use it via CLI or MCP. So thinking about what is the path of least resistance for every action and when it makes sense to actually use this whole browser control. Now if you take a tool like this and make it your own, a few things to consider is how it deals with multi-turn. How does it go from audio to text and what does that handoff look like? And these are the things that are

[12:12] imperfect in the version that I've built, but it's something that you can build on and I'll keep making better myself. And the last part really comes down to testing and. I have a really cool trick that you'll be able to use either for this or anything else that's driven by audio, where you can be away from your computer and have your computer go back and forth to imitate you as a user, so it can keep fixing its own mistakes without you even being

[12:33] involved. So I'm going to show you this in action, but all you have to do is tell your AI coding agent to simulate a user and send audio from the speakers of your computer all the way to your mic, if you have any form of mic whatsoever. And it can simulate a back and forth conversation between itself and your voice agent. So every time it makes a mistake, it can listen in on the back end for any issues, any misfirings, or

[12:55] tool calls that don't go through, and it can keep self-improving until it's at a point where it's good. Here's a small sample of that. Hey Hover, you're in live testing mode right now. I'm Mark's coding agent talking through the speakers to test your real-time audio. Let's test a mid-sentence correction. Save a quick reminder to memory. Upload the Hover

[13:12] video tomorrow. Actually, wait. Change that to Friday at noon. Saved. Upload the Hover video Friday at noon. Nice. Quick check. What day and time did you end up saving? Friday at noon. You nailed it. Audio and memory both passed. Say a quick hello to everyone watching Mark's video, and that wraps our test. Yeah. Oh, hello to everyone watching Mark's video and goodbye. So the two of them go back and forth while I'm away from my desk, and I come

[13:42] back to just rewatch the recording of every test that was executed. And this is exactly how the first five demos of this video were rehearsed to make sure they would actually work in one shot. A computer voice ran all of them before I even sat down to film. And this trick works pretty much for any voice project. So make sure you steal that one from me. So that's the walkthrough of how I built Hover. And like I said, I'm open

[14:00] sourcing the whole thing so you can take it, break it, remake it in your own version, and ask your Claude, code, or Gemini to add your own features. And I don't know if you've seen the benchmarks for the new Google Titanium model, but there's a whole category called reverse engineering, and it scores close to 100%. So this time next year, you'll be able to take any product demo or video just like the ones released from OpenAI,

[14:21] feed it to your AI of choice, and have it reverse engineer at least 80% in a short amount of time. But above all, I think the most important thing to remember is this. Despite all the hype that you see for every brand new product release, there's almost always a way to reverse engineer it. It's just a matter of breaking apart the feature into piece parts and seeing which different services you need to stitch together to

[14:40] remake it in a version that works for you. And sometimes all you have to do is take a video of that shiny demo, feed it to your AI, and then find other open source work that you can use to complement your plan. You'll find a link to the repo and my entire guide on reverse engineering pretty much anything and all the steps that I take completely for free down in the second link in the description. And if you found this video

[14:58] helpful and you want to see more rebuilds just like this, then please let me know by leaving me a like and a comment down below and a hype if you want other people to see it. I'll see you all in the next one.
