// The Sand Circle — voice content.
// Plain data plus one deterministic picker. No imports, no side effects.
// Every string is at most 70 characters. Placeholders: {you}, {stake}, {pot}.

export const RIVAL_LINES = {
  pip: {
    greet: [
      "Oh — hello. You're the one with the purse, then.",
      "Pip Wren. I only play small. Please don't laugh.",
      "Mind the sand, friend. It gets in everything, doesn't it.",
      "I brought ten coins and a lot of hope. That's the lot.",
    ],
    terms: [
      "Ten coins or less, friend. That's the whole rule.",
      "Too rich for me. Ten and under, or not at all.",
      "I only play ten or less. Small life, but it's mine.",
      "Put some back, friend. Ten or under and I'm your man.",
    ],
    accept: [
      "All right. All right. I'll match that much.",
      "Ten's fine. Ten's fine. My hands are steady.",
      "I'll take the bet. Don't tell my mother.",
      "Yes — yes, before I lose my nerve.",
    ],
    sure: [
      "You're sure? Because I'm sure. I'm sure.",
      "Sealed, then. My knees are only slightly knocking.",
      "Aye, twice over. Let the dust settle where it likes.",
      "Sure. Whatever the dice say, we shake after.",
    ],
    win: [
      "I won? I won! Somebody mark the day.",
      "Oh. Oh! That's more than I came in with.",
      "Don't crowd me, I'm counting. Fourteen. Fourteen!",
      "I'd dance, but my knees have plans of their own.",
    ],
    lose: [
      "Of course. Of course it went that way.",
      "It's only coins. Only coins. Only coins.",
      "I'll walk it off. The sand's soft enough for it.",
      "You hit hard for someone so cheerful about it.",
    ],
    walk: [
      "That's my lot. I'm cleaned out, friends.",
      "Purse is empty. I'll be at the well, sighing.",
      "No more for me. I know when a pocket's done.",
      "Good fight. I'm off to count what isn't there.",
    ],
    broke: [
      "Every coin, gone. The circle keeps what it likes.",
      "I'm cleaned out. Don't look at me kindly.",
      "Nothing left but sand in my boots now.",
      "That's the last of the Wren fortune, then.",
    ],
  },

  nell: {
    greet: [
      "Nell Twice. I bet twice, I laugh twice, and I never say sorry.",
      "Well, look who wandered in with a heavy purse.",
      "You and me, then. The sand's already warm.",
      "I've got a good feeling. I always have a good feeling.",
    ],
    terms: [
      "Half my stake, minimum. My ten doubles; you cover half.",
      "My stake doubles after every loss. You cover at least half.",
      "Whatever my pile has grown to, bring half of it. Rule's a rule.",
      "Match half my pile or leave your spot empty.",
    ],
    accept: [
      "Now that's a bet I can chew on.",
      "In. Terribly in. I'm already spending it.",
      "Ha! There's a spine in your purse after all.",
      "Ten on the table, and I'll double it after.",
    ],
    sure: [
      "Twice, then. Twice is how I like everything.",
      "Sealed and sworn. Don't you dare blink now.",
      "Aye, again. The dice don't lose my nerve for me.",
      "One more yes and the sand decides the rest.",
    ],
    win: [
      "That's Twice two and a hundred more where that came from.",
      "Ha! I told you. I've been telling you.",
      "Stack it up, friend. Slowly, so I can enjoy it.",
      "My luck's a stray dog and it follows me home.",
    ],
    lose: [
      "Ugh. Right. So it's one of those days.",
      "That's one. One! And I'm doubling the next.",
      "Keep it, keep it. I've got twice the anger now.",
      "Laugh, then. I'd laugh if it were you.",
    ],
    walk: [
      "Nell Twice, cleaned right out. Write it down.",
      "I'm finished. Empty purse, full mouth, all complaints.",
      "No more doubling for me. I'll go drink something cold.",
      "The circle keeps my coins. It can keep my mood too.",
    ],
    broke: [
      "Cleaned out. Don't say a word. Not one.",
      "Every coin's gone. I'll sulk on the terrace.",
      "I bet big, I lost big, and the sand said nothing.",
      "My purse got quiet. I hate when it gets quiet.",
    ],
    doubled: [
      "Doubled down. {stake} coins of pure good idea.",
      "Lost, so I'm up to {stake}. That's how Twice works.",
      "{stake} on the table now. Twice the fun, twice the fool.",
      "I don't sit out. I double. {stake} says so.",
      "You saw that loss. Now see {stake} coins shoved right back.",
    ],
  },

  brann: {
    greet: [
      "Brann Oake. I watch first. Then I take my time.",
      "Slow hands, steady purse. Sit down, friend.",
      "The sand's good today. Clean, dry, honest.",
      "Name's Brann. Two wins and I go home. Remember it.",
    ],
    terms: [
      "Sixty's my ceiling. Not a coin over sixty.",
      "That's past sixty, friend. I match up to sixty.",
      "I don't chase it. Sixty's the most I'll ever sit down.",
      "Bring it under sixty and we'll have a fight.",
    ],
    accept: [
      "That's within reach. I'll meet it.",
      "A fair size. I'll put the same up.",
      "Agreed. Money's quiet in the middle of the table.",
      "Matched. Let's not waste the sunlight.",
    ],
    sure: [
      "Twice, and no more after. I know what I'm signing.",
      "Certain. I've counted it twice already.",
      "Sealed. Keep it tidy and I'll keep it quiet.",
      "Aye. The rest is up to the dice.",
    ],
    win: [
      "That's one. Best step back, friend.",
      "Good swing. Good sand. Bad day for your purse.",
      "Paid, counted, put away before the wind gets ideas.",
      "That's one win toward my coat pocket.",
    ],
    lose: [
      "Mm. You earned that. I'll not cry in the sand.",
      "That's a scratch on the purse. I've had worse.",
      "Off you go with it, then. Well fought.",
      "I'll remember that swing longer than the coins.",
    ],
    walk: [
      "Two wins. That's the deal, and I keep it. Good day.",
      "I said I'd walk after two. I keep my word to {you}.",
      "Coins are mine, sand is yours. I'm off home.",
      "Second win. Don't pull up a stone — I'm going.",
    ],
    broke: [
      "Purse is empty. That's that, then.",
      "You've had the last of my coins. I'll shake your hand.",
      "Nothing left to sit down with. Well played.",
      "I've been walked backwards out of my own plan.",
    ],
  },

  sabine: {
    greet: [
      "Sabine. This circle answers to me, one coin at a time.",
      "Come in. The sand has been waiting for {you}.",
      "You've climbed the ladder. Now you stand on the top step.",
      "Champion, they call me. I call it a good afternoon.",
    ],
    terms: [
      "Twenty-five to sit with me. Less if it's your whole purse.",
      "I take twenty-five and up, or the whole of a smaller purse.",
      "Bring twenty-five coins, or bring everything you own.",
      "My price is twenty-five. A smaller purse may still try.",
    ],
    accept: [
      "Accepted. I'll match whatever you carry in.",
      "Put it up, then. The circle is patient, but not much.",
      "Done. You'll want a steady breath for this.",
      "Very well. Coins down, hands up, mouth closed.",
    ],
    sure: [
      "Twice. Good. Now nobody takes it back.",
      "Sworn twice. The sand heard it, and the sand is fair.",
      "Yes. Would you like to count them? Do.",
      "Confirmed. Let the record show two willing purses.",
    ],
    win: [
      "Held. Again. The sand does not favour {you} today.",
      "You swung well. It wasn't enough this time.",
      "The circle pays me because I'm still standing on it.",
      "Good fight. Take the sand, leave the coins.",
    ],
    lose: [
      "Oh. So it is that kind of afternoon.",
      "Well struck. I'll tell no one, and no one will ask.",
      "The champion is down and the crowd saw every step.",
      "Keep the pot. I'll keep the lesson.",
    ],
    walk: [
      "The sand keeps me. It will not keep my coins as well.",
      "I've lost the circle's good mood. I'll take my leave.",
      "Champions know when a room has turned. This one has.",
      "We're done. Walk out ahead of me, you've earned it.",
    ],
    broke: [
      "My purse, empty. This has not happened in some years.",
      "All my coins. Well. There's a first for everything.",
      "Cleaned out. The sand is fair, and it is never kind.",
      "You've beaten the champion and emptied her pockets.",
    ],
  },
};

export const DUEL_LINES = {
  left: {
    win: [
      "Left takes it. The sand says so, and it owes him nothing.",
      "Left hand up, right hand empty. The circle pays its debts.",
      "Left gets the coins. Right, the walk home for reflection.",
      "Right went down swinging. Left went down to the purse.",
      "The left corner takes the pot and the bragging rights.",
      "Left raises a fist, right nods, everyone regroups.",
    ],
    lose: [
      "Right takes it. Left, that was brave and expensive.",
      "The right side collects, the left side contemplates sand.",
      "Left put up a good argument. Right had a better counter.",
      "Right gets the pot. Same stool for Left, thinner purse.",
      "Left, you can still swing. You just can't win them all.",
    ],
  },
  right: {
    win: [
      "Right takes the pot. Left, the sand has your name on it.",
      "Right stands up, left sits down. That's the trade today.",
      "The coins travel left to right. Nobody argues with dust.",
      "Right wins, and does a lap the crowd will describe all week.",
      "Right side, paid. Left side, planning a better evening.",
      "Right gets the purse and the smug little grin.",
    ],
    lose: [
      "Left takes it. Right, keep your chin up and your coins down.",
      "The left corner collects. The right corner asks why.",
      "Right fought like a wall and fell like one. Left is paid.",
      "Left wins, Right learns, the crowd buys another drink.",
      "Right, that pot was never yours. Left just proved it.",
    ],
  },
};

export const ANNOUNCER = {
  intro: [
    "Welcome to the Sand Circle! Two purses, one sand pit, no promises.",
    "Coins on the stone, friends. The bell decides the rest.",
    "Step in, close in, hands up. The circle is open.",
    "Fresh sand, old habits. Fighters, to your marks.",
    "No ranks here, no excuses. Just the dice and the dust.",
    "Strangers, rivals, regulars — take your place.",
  ],
  firstBlood: [
    "First blood! The crowd finds its voice.",
    "And there's the first one. Sand flies, so does the money.",
    "First clean hit of the bout, and it landed proud.",
    "Blood on the sand — well, mostly dust, but it counts.",
    "First blood! Someone's already regretting breakfast.",
  ],
  zeros: [
    "Nobody's touching anybody. The sand grows restless.",
    "Swing, miss, swing, miss. The crowd starts counting coins.",
    "Air, dust and whiffs. The circle holds its breath.",
    "Not a strike in sight. The money is getting nervous.",
    "Imagine a fight. That would be lovely. Still waiting.",
    "Both hands empty, both fighters humble. What a picture.",
    "They swing like they're chasing flies. Nice flies, though.",
  ],
  nearDown: [
    "One fighter's knees have gone into business for themselves.",
    "That bar is blood-red and the crowd is on its feet!",
    "One more clean hit ends this. Everybody knows it.",
    "They're swaying! The circle leans in for the finish!",
    "Hold your coins and your breath. This is the moment.",
  ],
  comeback: [
    "They were finished! The crowd says otherwise!",
    "Up off the sand and swinging! Did you all see that?",
    "The dying breath turned into a full swing. Remarkable.",
    "From the edge of the mat, back into the fight!",
    "The pot just changed its mind. Listen to that crowd.",
  ],
  doubleKo: [
    "Both down! Both down! Nobody is standing!",
    "Double knockout! The bell rings twice for nobody!",
    "They fell on the same breath. I have never — drink, everyone.",
    "Two fighters, one patch of sand, zero winners. Yet.",
    "A double fall! Sudden death, and the crowd loses its mind.",
  ],
  suddenDeath: [
    "Sudden death! Ten health each and not a single excuse!",
    "Both back up at ten apiece. The circle wants a decision.",
    "Sudden death — short fight, long memory, one empty purse.",
    "Ten and ten, and the next clean swing might finish it.",
    "The sand gets one more favour to give. Ten health each!",
  ],
  ko: [
    "And that's the end of it! The pot is paid!",
    "Knockout! One fighter down and the circle is quiet.",
    "Down goes a fighter! Count with me — well, don't bother.",
    "Knockout! The sand takes the last step for them.",
    "That's a knockout, friends. Now count the coins.",
    "Down! And the crowd is already spending the pot.",
  ],
  verified: [
    "Fingerprint matches! The dice kept their word.",
    "Verified! Every roll replayed, every coin accounted for.",
    "The seed checks out. The circle is honest. Who knew?",
    "Replay complete — same log, same winner. Sleep easy.",
    "Verified! No tricks under this particular stone.",
    "The hashes agree, friends. The sand was fair all along.",
  ],
};

export const CROWD_SHOUTS = [
  "Finish him, you lump!",
  "Two coins on the small one!",
  "Mind the sand, mind the teeth!",
  "Hit him again!",
  "My purse hurts just watching!",
  "Swing like you mean it!",
  "All chin and no plan, that one!",
  "Where's the blood? I paid a coin!",
  "Stand up, you're not a rug!",
  "Someone fetch the bucket!",
  "Both of them, one swing! Do it!",
  "The circle is hot today!",
  "Roll them bones!",
  "Not the face, I know his mother!",
  "Sit him down, he's tired!",
  "Coins on the sand, luck on the wind!",
];

export function line(list, n, vars = {}) {
  if (!Array.isArray(list) || list.length === 0) return "";
  const len = list.length;
  const idx = ((n % len) + len) % len;
  const template = list[idx];
  if (typeof template !== "string") return "";
  const values = vars || {};
  return template.replace(/\{(\w+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match
  );
}
