# It's Skydive, but FREE and Private

- **Video ID:** `n-KAMxddIpo`
- **URL:** https://www.youtube.com/watch?v=n-KAMxddIpo
- **Duration:** 9:10 (550s)
- **Language:** en

---

[00:00] Skyvern was just announced by OpenAI, and by golly, does it look good. Very useful, and in some cases, life-changing. Unfortunately though, for us in the UK, Switzerland, and the EU, it will take some time to get here. But fear not, open source is on the case. Enter FreeEvall, an open source alternative that can do just about anything Skyvern

[00:24] can do with one benefit. It's free. You can run it locally or with any model of your choice, including Claude, Gemini, or whatever you can find on OpenRouter. We're all about running local AI on this channel, so that will be of course what we'll be doing. And in

[00:40] this video, we'll take a little look at FreeEvall in action. What you can do and what you can't do with it, and I'll give you some benchmarks on what I think the best local model you can run with it is. Stick until the end because it's not all sunshine and roses with this app, but very promising indeed. So, FreeEvall literally launched on December 15th, probably hours after Skyvern, and it's already racked up 22,000 stars on

[01:05] GitHub. It's not the first time we've seen something like this, though. If you remember, Clicky launched about in May 2026, but it's closed source and it's more of an educational tool that can direct you towards actions. It can do agentic work, but as far as I can tell, you can't actually click on anything. Quite ironic for a tool called Clicky. I tried this when it first came out, and it was effectively a non-starter for me.

[01:30] FreeEvall promises to actually listen live to your voice and does things you tell it in real time, bypassing any need for a keyboard or mouse. You don't need to go as far as this cringy dude on Twitter throwing them away. You 100% know he pulled them out of the bin right afterwards, all for a photo for Twitter, anyway. So, let's see it in action. Really sorry, it wasn't until after I recorded this, you can't see the mouse.

[01:54] I'll leave on screen now what you should be seeing kind of hovering next to your mouse as you do things, but with me. It's just couldn't screen record the mouse for some reason. So this is just demo desk, a crappy little app just to show this off. So I can say something like set the text size to small. There we go. Uh, larger text for the resolution and turn off night shift too. Or turn on night shift rather. Here we go. And then the larger text for

[02:24] resolution. There we go. And I can flip through these here. Uh, let's go to number one. Search for poo poo pee pee bum bum. Click on the first result. Click search. Click search. There we go. Select the first result. There we go. Select the 26th of December. Actually 26th of January.

[02:57] That's, yeah, cool. So you can see that it works pretty well. That was using Gemini Live, which is obviously something we pay for. And as I said, we like to do local AI stuff on this channel. I noticed on my demo that the you couldn't see the mouse. Hopefully you can see that moving around here and it is listening. So if we come to here, you can see that I've got this live uh option selected that uses Gemini. It uses my API key, sends stuff

[03:26] off, and this is the only option when it comes to this sort of live interaction, always listening uh option. So if I get the settings here, a few things to point out is that you we can we can set it to private mode or we can do the whole screen. Obviously, sending off the whole screen is more computationally expensive. So one app is kind of like a way of reducing that. You can see I selected demo desk. I'll show you in my calendar how that

[03:54] compares on something slightly more intricate than the simple demo desk, cuz that's really, really important. But if we go to models here, you select model and provider local. And because I've unselected live there, and under voice, we go voice stays on the Mac. And this makes it so it's completely local, but I need to actually select um control space to get it to listen. So it's listening to me now. I've set this up for Quen 4

[04:23] 35B fast mode. Create a birthday party for Wednesday at 3:00.

[04:35] So you can see it's a little bit slower and it kind of struggles to get the the work done. That's the realistic nature of using this app uh with local models. They are slow. They're not as smart, unfortunately. So I built some tests that use three falls own instructions to the model, its own command reader and its own safety checks, and points them at copies of these apps in a headless

[04:58] browser. That way I could just run them all day and give you the results that you want. Rather than bore you with the details, here is my overall comparison of all the different models. Quen 4 first with thinking on and the control list, it finished all 24 tasks typically in about eight and a half seconds each. Thinking matters here. With it off, it often said done when the task wasn't finished. 31 times across both versions

[05:22] I tested. With thinking on, that happened just once. The second version is the four-bit Quen 4 with MTP, which stands for multi-token prediction. It wrote about 140 tokens a second against about 80 for the eight-bit version. But it scored the same, 24 out of 24 in the same eight and a half seconds. In my live runs, the reading screenshot took about 2.4 seconds a step and writing about reply about 0.9. So faster writing barely changes the

[05:53] total. Now here's the big one. DeepSeek released a new version of V4.1 flash called 1214 on the 14th as well, and it's built for this kind of work. DeepSeek's score on OS World, a test of real desktop tasks, is 83.3. Unsloth made a one-bit version that's still 233 gig to download, but about half of that is a table the model reads from the drive as it needs it, and it does that instead of holding it in memory. And it does run on this Mac. It

[06:25] loads in about 40 seconds and writes at about 14 to 21 tokens a second. It's good at this, too. With Thinking On and the control list, it got every one of the 24 tasks right, though three of them took longer than three full usual two-minute limit. The problem is time. A typical task took 46 seconds against eight and a half for Qwen 4. Without the control list, it finished 15 of 24, and a typical one took about 3 minutes. It's

[06:50] heavy on the Mac as well. It used 90 to 100 gig of memory, and even on the 96 watt charger, my battery went from 73 to 17% in under two and a half hours. So it runs, which is impressive for a model this size on a laptop, but for something you talk to and then wait for, it's too slow. Let me know if you want me to do my usual benchmarking and testing of DeepSeek. Next, two small models trained specifically to use computers. Hollow

[07:16] 3.1 at 4 billion parameters from H Company and UIMate at 9 billion from Tencent. Hollow is the best clicker of everything I tested. It hit 82 of 90 targets, and with Thinking Off, a typical click took under a second. But it's weaker at whole tasks. With Thinking On and the control

[07:35] list, it finished 21 of 24, and it failed the mail task all three times. UIMate finished 20 of 24 with Thinking On and the control list. On its own, though, its clicks almost always missed, six of 180. I used FreeForAll's command format, not 10 Cent's own, and I haven't tested 10 Cent, so this may not be a

[07:54] fair result for UIMate. So, if you're in the UK and want to skydive, I'd run FreeForAll with the four-bit Qwen 4 and MTP in private mode with Thinking On. Set up like that, it finished all 24 tasks typically in under 10 seconds and nothing left the Mac. The

[08:10] biggest model wasn't the best one. DeepSeek got the same score, but it took five times as long. But the elephant in the room here is that these tests were running text prompts and getting it to do certain things, which is great. But there's another uh aspect to all of

[08:24] this, and that's the voice. And that whole round trip and doing uh voice to text is just it's not fast enough at this point, and it doesn't replace SkyDive's immediacy when it comes to getting things done and replacing when if you've got motor abilities or anything like that. It's just not fast enough on that round trip. Gemini Live was significantly better, but the model is also not too smart. It didn't seem to get things right. But overall, I'm

[08:53] pretty excited about this tool. I'm excited about where it's going to go, and it's really good to have our eyes on these things and try them out with different models to see if we can get better results. But this is my test. This is what I concluded. Check out how I play with translation models here. Like, subscribe if you haven't already. Until next time, keep on vibing.
