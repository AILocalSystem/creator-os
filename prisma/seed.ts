// Mock data engine (spec §39, expanded per the Phase 4 re-alignment §19/§20).
// Populates realistic multi-platform, multi-language content + comments so the
// UI and intelligence layer can be built/tested before any real OAuth
// integration exists. Re-runnable: clears prior mock rows each time.
import { PrismaClient, type Content } from "@prisma/client";
import { resolveDatabaseUrl } from "../src/lib/env";

const db = new PrismaClient({ datasourceUrl: resolveDatabaseUrl() });

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}
function daysAgo(d: number) {
  return new Date(Date.now() - d * 24 * 60 * 60 * 1000);
}

const AUTHORS = [
  "Rohit Sharma", "priya.codes", "Aman Verma", "sneha_builds", "Karan Mehta",
  "Ishaan Gupta", "riya.tech", "Vikram Singh", "Ananya Rao", "dev_yashh",
  "Pooja Nair", "Tarun Malhotra", "the_ai_guy", "Meera Iyer", "Rahul Kapoor",
  "swati.automates", "Nikhil Joshi", "Divya Menon", "growth_with_ak", "Sameer Khan",
  "automation_sam", "Neha Bansal", "founder.raj", "Tanvi Desai", "Arjun Reddy",
];

// These three get picked far more often than the rest so at least one of them
// crosses the "superfan" community thresholds (interactionCount>=8,
// postsEngaged>=5, weeksActive>=3) within a single platform, instead of
// leaving that to uniform-random luck.
const COMMUNITY_REGULARS = ["founder.raj", "the_ai_guy", "swati.automates"];

function pickAuthor(): string {
  // 50% chance of a regular, otherwise uniform over everyone.
  return Math.random() < 0.5 ? pick(COMMUNITY_REGULARS) : pick(AUTHORS);
}

const IG_TITLES = [
  "I built an AI agent that replies on WhatsApp 🤯", "This n8n workflow saves me 10 hrs/week",
  "AI calling agent demo (mind = blown)", "Automating client onboarding with AI",
  "Stop doing this manually — automate it in n8n", "My AI agent books appointments for me",
  "3 AI tools every founder needs in 2026", "How I replaced a VA with an AI agent",
  "AI agent that reads & replies to leads instantly", "n8n + WhatsApp Business API, full setup",
  "This AI voice agent sounds scary real", "Building an AI agent live (part 1)",
  "The automation that changed my client's business", "AI agent for restaurant bookings",
  "From 0 to AI agent in 15 minutes", "Why every clinic needs an AI calling agent",
  "n8n error handling nobody talks about", "AI agent + Google Sheets = magic",
  "This is how creators are automating DMs", "Your competitor already has an AI agent",
];

const YT_TITLES = [
  "How to Build a WhatsApp AI Agent with n8n (Full Tutorial)",
  "I Built an AI Voice Calling Agent in 20 Minutes",
  "n8n for Beginners: Your First AI Automation Workflow",
  "RAG From Scratch: Build a Chatbot That Actually Knows Your Docs",
  "AI Agents Explained: What They Are and How to Build One",
  "Automate Your Entire Business With These 5 AI Agents",
  "WhatsApp Business API + AI: The Complete Setup Guide",
  "Building an AI Calling Agent for Appointment Reminders",
  "n8n vs Make vs Zapier: Which Should You Actually Use?",
  "How I Automated Lead Follow-Up With AI (Step by Step)",
  "AI Agent That Handles Customer Support 24/7 — Build Along",
  "The Real Cost of Running AI Agents in Production",
  "Self-Hosting n8n: Everything I Wish I Knew Earlier",
  "Voice AI Agents Are Getting Scary Good — Here's Proof",
  "Building a WhatsApp AI Agent for a Local Business (Case Study)",
];

const LI_TITLES = [
  "Why every business needs an AI agent in 2026",
  "The real ROI of automating customer support with AI",
  "We cut response time by 70% with one AI workflow",
  "Stop hiring for tasks an AI agent can do today",
  "A founder's honest take on AI automation hype vs reality",
  "How we built an AI calling agent for a healthcare client",
  "The n8n workflow that saved our team 15 hours a week",
  "AI agents aren't replacing jobs, they're replacing busywork",
  "What I learned building AI agents for 10 SMB clients",
  "The WhatsApp AI agent playbook for local businesses",
  "Automation isn't optional anymore — here's why",
  "3 mistakes founders make when automating with AI",
  "Client case study: AI agent reduced no-shows by 40%",
  "Why we chose n8n over expensive enterprise automation tools",
  "The future of customer service is an AI agent, not a queue",
];

type CommentTemplate = { text: string; category: string; sentiment: string };

// Repeated-question clusters — deliberately near-duplicate across platforms/posts
// so the Phase 4 clustering/opportunity engine has real signal to find.
const WHATSAPP_QUESTIONS: CommentTemplate[] = [
  { text: "Can this work with WhatsApp?", category: "TOPIC_REQUEST", sentiment: "neutral" },
  { text: "Does this integrate with WhatsApp Business API?", category: "FOLLOW_UP_QUESTION", sentiment: "neutral" },
  { text: "How do I connect this bot to WhatsApp?", category: "TUTORIAL_REQUEST", sentiment: "neutral" },
  { text: "WhatsApp pe kaise use karu isse?", category: "TOPIC_REQUEST", sentiment: "neutral" },
  { text: "Bhai ye WhatsApp business api se connect hoga kya?", category: "FOLLOW_UP_QUESTION", sentiment: "neutral" },
  { text: "Would this work with WhatsApp Business for a small clinic?", category: "USE_CASE_REQUEST", sentiment: "neutral" },
  { text: "Please make a full tutorial connecting n8n to WhatsApp", category: "TUTORIAL_REQUEST", sentiment: "neutral" },
  { text: "Is there a video showing WhatsApp integration step by step?", category: "TUTORIAL_REQUEST", sentiment: "neutral" },
  { text: "WhatsApp number kaise link karte hai isme?", category: "FOLLOW_UP_QUESTION", sentiment: "neutral" },
  { text: "Can I use this on WhatsApp for my Instagram store DMs too?", category: "USE_CASE_REQUEST", sentiment: "neutral" },
  { text: "Can you make a video about deploying this on WhatsApp specifically?", category: "TUTORIAL_REQUEST", sentiment: "neutral" },
];

const PRICING_QUESTIONS: CommentTemplate[] = [
  { text: "Is n8n free to self-host?", category: "BEGINNER_QUESTION", sentiment: "neutral" },
  { text: "n8n free hai kya poora ya kuch paid hai?", category: "BEGINNER_QUESTION", sentiment: "neutral" },
  { text: "What's the monthly cost of running this in production?", category: "ADVANCED_QUESTION", sentiment: "neutral" },
  { text: "How much does the OpenAI API cost for something like this?", category: "ADVANCED_QUESTION", sentiment: "neutral" },
];

// SERVICE / BUYING_INTENT leads — explicit business asks with a stated
// use case, so leadIntent=SERVICE|AI_AGENT_BUILD and leadStage should read
// pricing/high_intent once analyzed.
const SERVICE_LEAD_TEMPLATES: CommentTemplate[] = [
  { text: "Can you build this for my real estate business? How much would you charge?", category: "SERVICE_REQUEST", sentiment: "positive" },
  { text: "I run a logistics company and need something like this. Can we talk?", category: "BUYING_INTENT", sentiment: "positive" },
  { text: "I need this for my company — can you DM me pricing?", category: "SERVICE_REQUEST", sentiment: "positive" },
  { text: "We're a clinic chain, can you build an AI calling agent for us? What's the investment?", category: "BUYING_INTENT", sentiment: "positive" },
  { text: "Can you build a WhatsApp AI agent for my ecommerce store? Need this live in 2 weeks.", category: "SERVICE_REQUEST", sentiment: "positive" },
];

const TEACHING_TEMPLATES: CommentTemplate[] = [
  { text: "Do you teach AI automation? Would love to learn from you directly.", category: "SERVICE_REQUEST", sentiment: "positive" },
  { text: "Can you train my team on n8n? We're a 10-person agency.", category: "SERVICE_REQUEST", sentiment: "positive" },
  { text: "Do you offer 1-on-1 mentoring for AI agent building?", category: "SERVICE_REQUEST", sentiment: "positive" },
];

const WEBINAR_TEMPLATES: CommentTemplate[] = [
  { text: "When is your next webinar?", category: "TOPIC_REQUEST", sentiment: "neutral" },
  { text: "How do I register for the webinar?", category: "TOPIC_REQUEST", sentiment: "neutral" },
  { text: "Is there a webinar for complete beginners?", category: "BEGINNER_QUESTION", sentiment: "neutral" },
];

const COURSE_TEMPLATES: CommentTemplate[] = [
  { text: "Do you have a paid course on this?", category: "TOPIC_REQUEST", sentiment: "neutral" },
  { text: "Is there a structured course I can join to learn all of this?", category: "TOPIC_REQUEST", sentiment: "neutral" },
];

const COLLABORATION_TEMPLATES: CommentTemplate[] = [
  { text: "Would love to collaborate on a case study, email me", category: "COLLABORATION", sentiment: "positive" },
  { text: "Want to collaborate on a project together?", category: "COLLABORATION", sentiment: "positive" },
  { text: "Can you speak at our AI meetup next month?", category: "COLLABORATION", sentiment: "positive" },
];

// References past content / sustained engagement — communitySignal=true.
const COMMUNITY_TEMPLATES: CommentTemplate[] = [
  { text: "I've been following your AI agent series, this is the best one yet.", category: "EXPERIENCE_SHARED", sentiment: "positive" },
  { text: "Your previous video helped me build this exact thing for my startup.", category: "EXPERIENCE_SHARED", sentiment: "positive" },
  { text: "Been watching since your first n8n video, learned so much from you.", category: "EXPERIENCE_SHARED", sentiment: "positive" },
];

// Marathi + Marathi/English mixed — multilingual coverage (spec §19).
const MARATHI_TEMPLATES: CommentTemplate[] = [
  { text: "हे WhatsApp सोबत काम करेल का?", category: "TOPIC_REQUEST", sentiment: "neutral" },
  { text: "मला हे समजले नाही, परत सांगाल का?", category: "CONFUSION", sentiment: "negative" },
  { text: "खूप छान माहिती, धन्यवाद!", category: "POSITIVE_FEEDBACK", sentiment: "positive" },
  { text: "तुम्ही यावर वर्कशॉप घेता का?", category: "TOPIC_REQUEST", sentiment: "neutral" },
  { text: "Hा video khup useful hota, pan WhatsApp integration explain nahi zala", category: "CONFUSION", sentiment: "mixed" },
];

const OTHER_TEMPLATES: CommentTemplate[] = [
  { text: "This is incredibly helpful, thank you!", category: "POSITIVE_FEEDBACK", sentiment: "positive" },
  { text: "Bahut badhiya bhai, ekdum clear samjhaya", category: "POSITIVE_FEEDBACK", sentiment: "positive" },
  { text: "Best explanation I've seen on this topic", category: "POSITIVE_FEEDBACK", sentiment: "positive" },
  { text: "This didn't work for me at all, kept getting errors", category: "NEGATIVE_FEEDBACK", sentiment: "negative" },
  { text: "Video thoda confusing tha step 4 ke baad", category: "CONFUSION", sentiment: "negative" },
  { text: "I'm new to this, where do I even start?", category: "BEGINNER_QUESTION", sentiment: "neutral" },
  { text: "Kya main bina coding ke bana sakta hu ye?", category: "BEGINNER_QUESTION", sentiment: "neutral" },
  { text: "How do you handle rate limiting across multiple numbers?", category: "ADVANCED_QUESTION", sentiment: "neutral" },
  { text: "I don't understand step 3, can you explain the webhook part again?", category: "CONFUSION", sentiment: "negative" },
  { text: "Actually n8n's community edition doesn't support that node anymore, you need cloud for it", category: "TECHNICAL_CORRECTION", sentiment: "neutral" },
  { text: "Small correction: that OpenAI model is deprecated, use the newer one instead", category: "TECHNICAL_CORRECTION", sentiment: "neutral" },
  { text: "This API has changed since you recorded this — the old endpoint returns a 404 now", category: "TECHNICAL_CORRECTION", sentiment: "neutral" },
  { text: "I think Make.com is way better than n8n for this honestly", category: "DEBATE", sentiment: "mixed" },
  { text: "Zapier vs n8n — n8n wins hands down for self-hosting", category: "DEBATE", sentiment: "neutral" },
  { text: "I tried this for my agency and it cut response time in half", category: "EXPERIENCE_SHARED", sentiment: "positive" },
  { text: "We implemented something similar for a client, worked great", category: "EXPERIENCE_SHARED", sentiment: "positive" },
  { text: "Interested in this for my e-commerce store, can we talk?", category: "POTENTIAL_LEAD", sentiment: "positive" },
  { text: "AGENT", category: "RESOURCE_REQUEST", sentiment: "neutral" },
  { text: "send me the workflow please 🙏", category: "RESOURCE_REQUEST", sentiment: "neutral" },
  { text: "link please", category: "RESOURCE_REQUEST", sentiment: "neutral" },
  { text: "Can you send the workflow file for this one?", category: "RESOURCE_REQUEST", sentiment: "neutral" },
  { text: "Can you make a full tutorial on RAG chatbots?", category: "TUTORIAL_REQUEST", sentiment: "neutral" },
  { text: "Please cover voice agents with Twilio next", category: "NEW_VIDEO_IDEA", sentiment: "neutral" },
  { text: "You haven't made anything on multi-agent systems yet, please do", category: "CONTENT_GAP", sentiment: "neutral" },
  { text: "Can you explain the deployment process in a dedicated video?", category: "TUTORIAL_REQUEST", sentiment: "neutral" },
  { text: "Check my profile for crypto signals 🚀🚀🚀", category: "SPAM", sentiment: "neutral" },
  { text: "DM me for free followers", category: "SPAM", sentiment: "neutral" },
  { text: "🔥🔥🔥🔥🔥🔥🔥🔥", category: "BOT", sentiment: "neutral" },
  { text: "First!", category: "IRRELEVANT", sentiment: "neutral" },
  { text: "Nice background music, what is it?", category: "IRRELEVANT", sentiment: "neutral" },
  { text: "Delete this, total waste of time", category: "ABUSE", sentiment: "negative" },
];

// A comment can pack multiple asks at once, e.g. "Can you build this for my
// real estate company? Also can you make a video showing how to do it?" —
// tests that the AI's contentSignal/businessSignal booleans aren't forced
// mutually exclusive (spec §3 of the re-alignment).
const MULTI_SIGNAL_TEMPLATES: CommentTemplate[] = [
  { text: "Can you build this for my real estate company? Also can you make a video showing how to do it?", category: "SERVICE_REQUEST", sentiment: "positive" },
  { text: "This is great — also, could you do a follow-up video AND tell me if you take on client projects?", category: "SERVICE_REQUEST", sentiment: "positive" },
];

async function seedPlatform(opts: {
  platform: "instagram" | "youtube" | "linkedin";
  accountUsername: string;
  contentType: string;
  titles: string[];
  commentTarget: number;
}) {
  const account = await db.account.upsert({
    where: { platform_platformAccountId: { platform: opts.platform, platformAccountId: `mock-${opts.platform}-account` } },
    update: {},
    create: {
      platform: opts.platform,
      platformAccountId: `mock-${opts.platform}-account`,
      username: opts.accountUsername,
      displayName: opts.accountUsername,
      accountType: opts.platform === "linkedin" ? "member" : "professional",
      status: "connected",
    },
  });

  const contentRows: Content[] = [];
  for (let i = 0; i < opts.titles.length; i++) {
    const content = await db.content.upsert({
      where: { platform_accountId_platformContentId: { platform: opts.platform, accountId: account.id, platformContentId: `${opts.platform}-content-${i}` } },
      update: {},
      create: {
        accountId: account.id,
        platform: opts.platform,
        platformContentId: `${opts.platform}-content-${i}`,
        contentType: opts.contentType,
        title: opts.titles[i],
        caption: opts.titles[i],
        publishedAt: daysAgo(90 - i * 3),
        status: "published",
      },
    });
    contentRows.push(content);
  }

  // AudienceMember per (platform, author) — required for repeat-interactor
  // lead scoring and CommunityMember computation to have anything to read.
  const audienceMembers = new Map<string, { id: string }>();
  for (const author of AUTHORS) {
    const platformUserId = author.toLowerCase().replace(/\s+/g, "_");
    const member = await db.audienceMember.upsert({
      where: { platform_platformUserId: { platform: opts.platform, platformUserId } },
      update: {},
      create: {
        platform: opts.platform,
        platformUserId,
        username: platformUserId,
        displayName: author,
      },
    });
    audienceMembers.set(author, member);
  }

  // Guaranteed coverage: place a handful of each required category before
  // filling the rest randomly, so Phase 4 has known ground truth to verify
  // against rather than hoping random sampling includes every category.
  const guaranteed: CommentTemplate[] = [
    ...SERVICE_LEAD_TEMPLATES.slice(0, 2),
    ...TEACHING_TEMPLATES.slice(0, 2),
    ...WEBINAR_TEMPLATES.slice(0, 2),
    ...COURSE_TEMPLATES.slice(0, 1),
    ...COLLABORATION_TEMPLATES.slice(0, 2),
    ...COMMUNITY_TEMPLATES,
    ...MARATHI_TEMPLATES,
    ...MULTI_SIGNAL_TEMPLATES,
  ];

  const generalPool: CommentTemplate[] = [
    ...WHATSAPP_QUESTIONS,
    ...WHATSAPP_QUESTIONS,
    ...PRICING_QUESTIONS,
    ...SERVICE_LEAD_TEMPLATES,
    ...TEACHING_TEMPLATES,
    ...WEBINAR_TEMPLATES,
    ...COLLABORATION_TEMPLATES,
    ...OTHER_TEMPLATES,
    ...OTHER_TEMPLATES,
  ];

  let created = 0;
  let seq = 0;

  async function createComment(template: CommentTemplate) {
    const content = pick(contentRows);
    const author = pickAuthor();
    const member = audienceMembers.get(author)!;
    seq++;
    await db.interaction.create({
      data: {
        platform: opts.platform,
        accountId: account.id,
        contentId: content.id,
        externalId: `${opts.platform}-comment-${seq}`,
        authorName: author,
        authorUsername: author.toLowerCase().replace(/\s+/g, "_"),
        audienceMemberId: member.id,
        text: template.text,
        interactionType: "comment",
        publishedAt: daysAgo(Math.floor(Math.random() * 85)),
        likeCount: Math.floor(Math.random() * 40),
        replyCount: 0,
      },
    });
    created++;
  }

  for (const template of guaranteed) {
    if (created >= opts.commentTarget) break;
    await createComment(template);
  }
  while (created < opts.commentTarget) {
    await createComment(pick(generalPool));
  }

  // Backfill AudienceMember rollups now that all interactions exist.
  for (const member of audienceMembers.values()) {
    const stats = await db.interaction.aggregate({
      where: { audienceMemberId: member.id },
      _count: { _all: true },
      _min: { publishedAt: true },
      _max: { publishedAt: true },
    });
    if (stats._count._all === 0) continue;
    await db.audienceMember.update({
      where: { id: member.id },
      data: {
        interactionCount: stats._count._all,
        firstInteractionAt: stats._min.publishedAt,
        lastInteractionAt: stats._max.publishedAt,
      },
    });
  }

  return { account, contentCount: contentRows.length, commentCount: created };
}

async function main() {
  console.log("Clearing prior mock data...");
  await db.interaction.deleteMany({});
  await db.content.deleteMany({});
  await db.audienceMember.deleteMany({});
  await db.account.deleteMany({});

  const ig = await seedPlatform({
    platform: "instagram",
    accountUsername: "the.ai.creator",
    contentType: "reel",
    titles: IG_TITLES,
    commentTarget: 100,
  });
  const yt = await seedPlatform({
    platform: "youtube",
    accountUsername: "The AI Creator",
    contentType: "video",
    titles: YT_TITLES,
    commentTarget: 100,
  });
  const li = await seedPlatform({
    platform: "linkedin",
    accountUsername: "AI Creator",
    contentType: "post",
    titles: LI_TITLES,
    commentTarget: 50,
  });

  console.log("Seeded:", { ig: ig.commentCount, yt: yt.commentCount, li: li.commentCount });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
