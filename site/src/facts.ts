// What a page's hieroglyph tells whoever clicks it (sign.ts): how it was read,
// and what's known of it. Nothing on the page says it can be clicked. Only what
// Egyptologists agree on goes here; where they don't, it says so.

import type { SignName } from './glyphs';

export interface Facts {
  /** How it was read, or what it did where it wasn't. Egyptian was written without vowels, so those here are by convention. */
  read: string;
  facts: string[];
}

export const FACTS: Record<SignName, Facts> = {
  A2: {
    read: 'Often silent: put after words for what the mouth and the mind do.',
    facts: [
      'To speak ends in this man, and so does to be silent. So do to eat, to drink, to think and to love.',
      'Books of advice, which boys learned to write by copying, praise the “silent man”: one who thinks first and keeps his temper.',
    ],
  },
  A26: {
    read: 'Often silent: put after words for calling.',
    facts: [
      'It ends the word for “to summon”, and the little word “O!” that opens many a prayer.',
      'In a tale of the Middle Kingdom, a peasant who has been robbed complains to an official so well that he’s kept waiting, through nine speeches, just so that they can be written down. He wins in the end.',
    ],
  },
  A28: {
    read: 'Often silent: put after words for being high, and for joy.',
    facts: [
      'The same man ends the words for rejoicing and for mourning. Arms go up for both.',
      'Put after “high”, he shows it as a child would: as far up as he can reach.',
    ],
  },
  A32: {
    read: 'Often silent: put after words for dancing and joy.',
    facts: [
      'A boy king, Pepi II, wrote to an official who was bringing him a dancer from far to the south: have people watch him on the boat, in case he falls in the water, and check on him ten times a night.',
      'The official, Harkhuf, was so proud of the letter that he had all of it carved on the front of his tomb.',
    ],
  },
  A53: {
    read: 'Often silent: put after words for mummies, statues and likenesses.',
    facts: [
      'It took about seventy days to make one. Much of that was drying the body in natron, a natural salt.',
      'One mummy could take hundreds of square meters of linen, much of it old sheets and clothes.',
      '“Mummy” comes from a Persian word for bitumen, which the blackened resin on them was mistaken for.',
    ],
  },
  C19: {
    read: 'Read Ptah: the god of Memphis.',
    facts: [
      'Craftsmen were his, and his high priest had the title “greatest of those who direct the craftsmen”.',
      'A text from Memphis says he made the world by thinking of it in his heart and saying it with his tongue.',
      '“Egypt” probably comes from him: Hut-ka-Ptah, “the house of Ptah’s spirit”, was a name for Memphis, and Greeks made Aigyptos of it.',
    ],
  },
  D2: {
    read: 'Read her: “face”, and also “on”.',
    facts: [
      'Egyptian artists nearly always drew people from the side. This is one of the few signs that looks straight back at you.',
      'The same sign wrote the little word “on”, because the two sounded alike. Most hieroglyphs work like that: a picture borrowed for its sound.',
    ],
  },
  D4: {
    read: 'Read ir: “to do” or “to make”.',
    facts: [
      'An eye that means “to do” is a pun: the words for “eye” and “make” had the same consonants.',
      'With a throne, it spells the name of Osiris, lord of the dead.',
      'Painted as a pair on the side of a coffin, eyes let the dead look out at the sunrise.',
    ],
  },
  D10: {
    read: 'Read wedjat: “the whole one”.',
    facts: [
      'Seth tore out the eye of Horus, and Thoth healed it. So it stood for whatever is sound again, and people wore it for protection.',
      'Its parts were long said to be the signs for a half, a quarter and so on down to a sixty-fourth. Many scholars now doubt it.',
      'The markings under it are those of a falcon’s face.',
    ],
  },
  D21: {
    read: 'Read er: “mouth”, and the sound r.',
    facts: [
      'It’s the r in Cleopatra’s cartouche.',
      'It also wrote fractions. A mouth over a number meant “one part in”, so a mouth over a ten was a tenth.',
      'Before burial, a priest touched a mummy’s lips with an adze in the Opening of the Mouth, so that the dead could eat, breathe and speak.',
    ],
  },
  D28: {
    read: 'Read ka.',
    facts: [
      'The ka was a person’s life force, made with them at birth. To die was to “go to one’s ka”.',
      'It lived on in the tomb, and needed food there. Offerings were made “for the ka of” whoever it was.',
      'A statue of King Hor, found at Dahshur, wears this sign on its head: it’s a statue of his ka.',
    ],
  },
  D35: {
    read: 'Read n: “not”.',
    facts: [
      'It’s a gesture: arms out, hands empty. There’s nothing here.',
      'In the hall of judgment, the dead said what they had not done, before 42 gods: not stolen, not killed, not told lies. Each denial in that part of the Book of the Dead begins with “not”.',
    ],
  },
  D36: {
    read: 'Read a: “arm”. It’s a sound from deep in the throat that English doesn’t have.',
    facts: [
      'The cubit was a forearm long, elbow to fingertip. The royal cubit was fixed at about 52 cm: seven palms of four fingers each.',
      'The Great Pyramid was laid out as 440 of them on each side, and its sides differ by only a few centimeters.',
    ],
  },
  D37: {
    read: 'Read di: “to give”.',
    facts: [
      'Kings are “given life”, which is this sign or one like it, and then an ankh. It’s carved after their names all over Egypt.',
      'Prayers for the dead begin “an offering that the king gives”. For some two thousand years they hardly changed.',
    ],
  },
  D45: {
    read: 'Read djeser: “sacred”, or “set apart”.',
    facts: [
      'It’s in the name of Djoser, whose step pyramid is the oldest. In his own time he was called Netjerikhet on it: “Djoser” is only known from later.',
      'Hatshepsut’s temple at Deir el-Bahari was called Djeser-djeseru: “most sacred of the sacred”.',
    ],
  },
  D46: {
    read: 'Read djeret: “hand”, and the sound d.',
    facts: [
      'In Cleopatra’s cartouche it writes the t, where Ptolemy’s has a loaf of bread. Champollion had to see that two signs could write one sound before the names would agree.',
      'After a battle, soldiers of the New Kingdom handed in the severed right hands of the enemy to be counted, and were paid in gold. One of them, Ahmose son of Ibana, listed his on the wall of his tomb.',
      'In 2011 archaeologists found pits of such hands in front of a throne room at Avaris.',
    ],
  },
  D50: {
    read: 'Read djeba: “finger”, and “ten thousand”.',
    facts: [
      'It’s a number by its sound: the two words had the same consonants.',
      'It was a measure as well. Four fingers made a palm, and seven palms a royal cubit.',
    ],
  },
  D54: {
    read: 'Often silent: put after a word to show that it moves.',
    facts: [
      'Come, go, run, enter and hurry all end in these legs. Readers needed the hint, as words were written without vowels and with no spaces between them.',
      'Turned to walk the other way, they end words for going back.',
    ],
  },
  E1: {
    read: 'Read ka, “bull”, or put after words for cattle.',
    facts: [
      'There was no money for most of Egypt’s history, but there were prices, in weights of copper. One potsherd has an ox for 120 deben, paid for with fat, five tunics, a kilt and a hide.',
      'The Apis was one living bull at a time, known by his markings. When he died he was mummified, and the search for the next began.',
    ],
  },
  E14: {
    read: 'Read tjesem: “hound”.',
    facts: [
      'Dogs had names, and we know dozens: Brave One, Reliable, Good Herdsman, and one called Useless.',
      'A guard dog, Abuwtiyuw, was buried like a noble. The king gave a coffin, fine linen and incense, and the stone that says so survives.',
    ],
  },
  E17: {
    read: 'Read sab: “jackal”, and “judge” or “dignitary”.',
    facts: [
      'Why a judge is a jackal, nobody knows. The two words may only have sounded alike.',
      'Gods of the dead were jackals too. It may be since real ones were seen about the graves, at the edge of the desert.',
    ],
  },
  E23: {
    read: 'Read ru: “lion”. Later, the sound l.',
    facts: [
      'It’s the l in both Ptolemy and Cleopatra, one of the signs that let Champollion check one name against the other.',
      'Older Egyptian spelling had no sign for l. Scribes needed one when foreign names came along, and the lion was borrowed for it.',
      'Lions were set on guard: waterspouts on temple roofs are often their heads.',
    ],
  },
  E34: {
    read: 'Read wen: the sound of “to be”, which it often writes.',
    facts: [
      'It’s the first sign in the name of Unas, whose pyramid is the oldest with texts carved inside.',
      'A province of Upper Egypt was called after the hare. Its capital, Hermopolis, was the city of Thoth, god of writing.',
      'Osiris had the name Wennefer, spelled with a hare. Greeks made Onnophris of it, and it lives on as Onuphrius, a saint’s name.',
    ],
  },
  F20: {
    read: 'Read nes, “tongue”, and also imy-r, “overseer”.',
    facts: [
      'That second one is a pun: imy-r sounds like “what’s in the mouth”, and that’s a tongue.',
      'So nearly every man in charge of anything, from granaries to the whole country, could have a tongue in his title.',
    ],
  },
  F21: {
    read: 'Read sedjem: “to hear”.',
    facts: [
      'People left stones carved with ears at temples, so that the god would hear them. One has 376.',
      'Ptah was called “the ear that hears”. A workman who had gone blind blamed a false oath by him, and begged him to listen.',
    ],
  },
  F34: {
    read: 'Read ib: “heart”, and “mind”.',
    facts: [
      'Egyptians thought with the heart. Embalmers took care to leave it in the body, and threw the brain away.',
      'In the hall of judgment it was weighed against a feather. A scarab laid on the mummy’s chest carried a spell asking the heart not to speak against its owner.',
      'To be happy was to be “long of heart”.',
    ],
  },
  F35: {
    read: 'Read nefer: “good”, “beautiful”.',
    facts: [
      'It looks like a lute, but it’s a heart with the windpipe above it.',
      'Nefertiti is “the beautiful one has come”, and Nefertari has it in her name too.',
      'It could also mean zero. Builders marked the level they measured from with it, and an accountant wrote it when nothing was left over.',
    ],
  },
  F36: {
    read: 'Read sema: “to unite”.',
    facts: [
      'On the sides of kings’ thrones, two gods tie the plants of Upper and Lower Egypt round this sign. It’s the country, made from two.',
      'It was borrowed for its sound. Lungs have nothing to do with uniting, though there are two of them on one pipe.',
    ],
  },
  G5: {
    read: 'Read Hor: the god Horus.',
    facts: [
      'Every king was Horus on earth. The first kings’ names were written in a picture of a palace with this falcon standing on it, long before there were cartouches.',
      'His eyes were said to be the sun and the moon.',
      'Falcons were mummified as gifts to the gods, and filled whole galleries under Saqqara.',
    ],
  },
  G26: {
    read: 'Read Djehuty: the god Thoth.',
    facts: [
      'Thoth was the scribe of the gods. He invented writing, and kept the record when hearts were weighed.',
      'In Plato, a king tells him that writing will make people forgetful, as they’ll trust in it and not in memory.',
      'Millions of ibises were mummified for him, and laid in galleries underground at Saqqara and Tuna el-Gebel.',
    ],
  },
  G36: {
    read: 'Read wer: “great”.',
    facts: [
      'A sparrow is drawn almost the same, but for its tail: the swallow’s is forked, and the sparrow’s is round. The swallow means “great”. The sparrow goes after words for what’s small or bad.',
      'The Book of the Dead has a spell for turning into a swallow, to come and go as one likes.',
    ],
  },
  G39: {
    read: 'Read sa: “son”.',
    facts: [
      'Nothing about the duck means “son”. The two words shared their consonants, and a duck is easier to draw.',
      'A duck beside a sun reads “Son of Ra”. Look for the pair just before a cartouche: it introduces the name the king was born with.',
    ],
  },
  H6: {
    read: 'Read shu, and also maat: “truth”, “order”.',
    facts: [
      'It’s the feather that the goddess Maat wears on her head. She was what is right: truth, justice, and the world working as it should.',
      'In the hall of judgment, the heart was put on one side of the scales and this on the other. They had to balance.',
      'Kings are shown holding out a tiny figure of her to the gods, as the best thing they had to give.',
    ],
  },
  H8: {
    read: 'Read sa in some titles: “son”. It’s also put after the names of goddesses.',
    facts: [
      'A word for “egg”, suhet, ends in it, and people spoke of a child in the womb as in the egg.',
      'Akhenaten’s hymn to the sun marvels at the chick that speaks in its shell, and is given breath there to keep it alive.',
    ],
  },
  I8: {
    read: 'Read hefen: “a hundred thousand”.',
    facts: [
      'When the flood went down, the pools it left were full of them.',
      'King Narmer’s mace-head counts 120,000 captives with one tadpole and two fingers, each finger being ten thousand. Few think that there were so many.',
    ],
  },
  L1: {
    read: 'Read kheper: “to become”, “to come into being”.',
    facts: [
      'The beetle rolls a ball of dung and buries it, and young beetles climb out of the ground. Egyptians saw life making itself, and a beetle that pushed the sun up each morning: the god Khepri.',
      'Amenhotep III sent out news on scarabs. One, of which more than a hundred copies survive, announces that he shot 102 lions in his first ten years as king.',
      'It’s in the middle of Tutankhamun’s throne name, Nebkheperure.',
    ],
  },
  L3: {
    read: 'Read aff: “fly”.',
    facts: [
      'Soldiers were given flies of gold. It’s thought to have been for not giving up, as a fly doesn’t.',
      'Queen Ahhotep, who helped drive out the Hyksos, was buried with three big ones on a chain.',
    ],
  },
  M1: {
    read: 'Put after the names of trees.',
    facts: [
      'Egypt had few that were good for timber. Cedar for ships and coffins came by sea from Lebanon.',
      'A goddess lived in the sycamore fig. Tombs show her leaning out of its branches to pour water for the dead.',
    ],
  },
  M4: {
    read: 'Read renpet: “year”.',
    facts: [
      'Its leaves are stripped off, and it’s notched, as a tally might be. The god Heh, who is “a million”, holds one in each hand.',
      'Years were counted from the start of each reign, and then from one again. So every date needs a king.',
    ],
  },
  M8: {
    read: 'Read sha, or akhet: the season of the flood.',
    facts: [
      'The year had three seasons of four months: the flood, the growing and the harvest. Five days were left over, and were added at the end.',
      'There was no leap day, so the calendar slid by a day every four years. In time, the season called the flood came when the river was low.',
    ],
  },
  M12: {
    read: 'Read kha: “a thousand”.',
    facts: [
      'Tombs ask those who pass to wish the dead “a thousand of bread, a thousand of beer”. Saying it aloud was enough to provide it.',
      'The lotus of the Nile is a water lily. It opens in the morning and shuts later in the day, so it stood for rebirth.',
    ],
  },
  M13: {
    read: 'Read wadj: “green”, and “fresh”.',
    facts: [
      'The oldest roll of papyrus that’s known was found in the tomb of Hemaka, an official of about 2900 BC. It’s blank.',
      'The oldest with writing are a boat crew’s logbook, and accounts. The crew, under one Merer, carried stone to Giza in the days of Khufu.',
    ],
  },
  M16: {
    read: 'Read ha. It also stood for Lower Egypt, the Delta.',
    facts: [
      'Paper gets its name from the plant, and its first job. Strips of the stem were laid side by side, a second layer across them, and beaten until they held.',
      'The same plant made boats, sandals, rope and baskets.',
      'It all but died out in Egypt, though it was once the sign for half the country.',
    ],
  },
  M18: {
    read: 'Read ii: “to come”.',
    facts: [
      'The reed is for the sound, and the legs are for the sense. Scribes ran the two together into one sign.',
      '“Welcome” was said much like this: “come, come in peace”.',
    ],
  },
  M20: {
    read: 'Read sekhet: “field”, “marsh”.',
    facts: [
      'The dead hoped to reach the Field of Reeds, which was Egypt again, only better, with grain taller than a person.',
      'There was still farm work to do there. So people were buried with little figures, shabtis, to answer “Here I am” when it was their turn.',
    ],
  },
  N5: {
    read: 'Read ra, “sun”, or heru, “day”, or put after words for time.',
    facts: [
      'A month was three weeks of ten days each.',
      'The sun had a name for each part of its way: Khepri in the morning, Ra at noon, and Atum in the evening.',
    ],
  },
  N8: {
    read: 'Often silent: put after words for sunlight, and for rising and shining.',
    facts: [
      'Akhenaten had his god drawn as a sun whose rays end in hands. Some of them hold out an ankh to him.',
      'His temples for it had no roofs, so that the light could come in.',
    ],
  },
  N11: {
    read: 'Read iah: “moon”. Also “month”.',
    facts: [
      'The first calendar went by the moon, and each month began on the morning when the old crescent could no longer be seen.',
      'Thoth was the moon’s god, and reckoned time by it.',
      'Its waning was the eye of Horus being hurt, and its waxing the eye being healed.',
    ],
  },
  N14: {
    read: 'Read seba, “star”, or dua, “morning”.',
    facts: [
      'The same sounds are in the word for “to teach”, which is spelled with a star.',
      'Thirty-six groups of stars, each rising in its turn, told the hours of the night. Tables of them were painted inside coffin lids.',
    ],
  },
  N25: {
    read: 'Read khaset: “desert”, “foreign land”.',
    facts: [
      'Egypt was the black land that the river flooded. All the rest was the red land, and this sign goes after the names of places out there.',
      'The Hyksos, who ruled the north for a century, are “rulers of foreign lands”. The word begins with this sign.',
    ],
  },
  N28: {
    read: 'Read kha: “to appear”, “to rise”.',
    facts: [
      'The sun does it at dawn, and a king did it when he took the throne: one word for both.',
      'It’s in Khafre, whose pyramid is the second at Giza, and in Khaemwaset, a prince who restored monuments that were a thousand years old in his own day.',
    ],
  },
  N31: {
    read: 'Read wat: “road”.',
    facts: [
      'It’s seen from above, but the shrubs are seen from the side. Egyptian artists drew each thing from where it’s easiest to know.',
      'The god Wepwawet is “the opener of the ways”. His jackal went ahead of the king in processions.',
      'Letters went by hand. In the Amarna letters, kings complain to each other of messengers who are kept waiting for years.',
    ],
  },
  N33: {
    read: 'Often silent: put after words for sand, metals and minerals.',
    facts: [
      'Three of them do for any number, as three of anything meant “many”. Three strokes were the usual way to make a plural.',
    ],
  },
  N35A: {
    read: 'Read mu: “water”.',
    facts: [
      'One ripple alone is the sound n. It takes three to be water.',
      'Our letter M probably began as a ripple like these. Miners in Sinai borrowed Egyptian pictures for the first sounds of their own words, and theirs for water began with m.',
      'It follows the words for rivers, washing, drinking and thirst.',
    ],
  },
  N36: {
    read: 'Read mer: “canal”.',
    facts: [
      'The word for “love” sounded like it, so a canal is often in it. Many kings were Meryamun, “beloved of Amun”.',
      'Letting the flood on to the fields, and holding it there, was everyone’s business. The dead swore to the gods that they had never dammed flowing water.',
    ],
  },
  O1: {
    read: 'Read per: “house”.',
    facts: [
      'It’s a plan of one, with a gap for the door.',
      '“Pharaoh” comes from it. Per-aa, the “great house”, was the palace, and later whoever lived in it, much as “the White House” says things today.',
      'With legs beneath it, a house means “to go out”.',
    ],
  },
  O6: {
    read: 'Read hut: “mansion”, “temple”.',
    facts: [
      'Put a falcon inside it and it’s Hathor, whose name is “house of Horus”.',
      'Nephthys is “lady of the mansion”, and wears it on her head, with a basket on top.',
    ],
  },
  O24: {
    read: 'Put after mer: “pyramid”, and after their names.',
    facts: [
      'Every one had a name. The Great Pyramid was “the Horizon of Khufu”.',
      'For more than 3,800 years, it was the tallest thing that anyone had built.',
      'Its builders weren’t slaves. Their town and cemetery are nearby, with bakeries, and bones that had been broken and set.',
    ],
  },
  O26: {
    read: 'Put after words for stelae: slabs set up to be read.',
    facts: [
      'The Rosetta Stone is a broken one. It ends by ordering copies for the temples in three scripts: “sacred writing”, “document writing” and Greek.',
      'What it says is less grand: tax relief for temples, and honors for a king of about thirteen.',
      'Many stelae curse whoever damages them.',
    ],
  },
  O28: {
    read: 'Read iun: “pillar”.',
    facts: [
      'Heliopolis, the sun god’s city, was Iunu, “the Pillars”. The Bible calls it On. It lies under the suburbs of Cairo.',
      'Stone columns copied plants: bundles of papyrus, lotus buds, palms. A temple’s hall of columns was the marsh where the world began.',
      'The peg on top is a tenon, which held the beam above.',
    ],
  },
  O31: {
    read: 'Read aa: “door”. It’s put after words for opening.',
    facts: [
      'In the Book of the Dead, the door to the hall of judgment won’t let anyone by who can’t name it. The bolt, the posts and the threshold each ask in turn.',
      'Tombs had false doors, carved in solid stone. Only the dead could come through, for the food left in front.',
    ],
  },
  O32: {
    read: 'Read seba: “gateway”.',
    facts: [
      'The words for “star” and “gateway” had the same consonants, so scribes often spelled this one with a star.',
      'Each morning a priest broke the clay seal on a god’s shrine, opened its doors, and greeted the statue inside.',
    ],
  },
  O34: {
    read: 'Read z, and later s: “bolt”.',
    facts: [
      'It’s one of the signs for a single sound. Z and s were two sounds at first. Once people said both alike, scribes used this and the sign of a folded cloth for either.',
      'Priests had words to say as they opened a god’s shrine each day: “The finger of Seth is withdrawn from the Eye of Horus.”',
    ],
  },
  O49: {
    read: 'Read niut: “town”.',
    facts: [
      'It ends the names of towns, and of Egypt itself: Kemet, “the black land”, after the soil that the Nile left.',
      'Thebes was often just “the Town”, as people near a big one say today. The Bible’s name for it, No, comes from that.',
    ],
  },
  O51: {
    read: 'Put after shenut: “granary”.',
    facts: [
      'Tombs had model granaries, so that the dead would never go hungry. In Meketre’s, little wooden scribes sit writing down each sack that’s carried in.',
      'Wages were paid in grain, so a granary was also a treasury. Under the Ptolemies you could pay someone by having grain moved to their account in another.',
    ],
  },
  P2: {
    read: 'Put after khenti: “to sail south”.',
    facts: [
      'The Nile flows north and the wind blows south. So a boat with its sail up is going south, against the river, and one without is going north.',
      'It was used even for travel by land.',
    ],
  },
  P3: {
    read: 'Read wia: “sacred boat”.',
    facts: [
      'Ra crossed the sky in one boat by day, and the underworld in another by night, where the serpent Apep tried every night to stop him.',
      'Gods traveled by boat even on land. Priests carried a statue in one on their shoulders, and people asked it questions as it passed. It answered by moving forward or back.',
    ],
  },
  P6: {
    read: 'Read aha: “to stand”.',
    facts: [
      'The mast is there for its sound. A pair of walking legs after it often shows that the word is about what legs do.',
      'Stories went on with a form of this word: “stood up” had come to mean just “then”.',
    ],
  },
  Q1: {
    read: 'Read set: “seat”, and “place”.',
    facts: [
      'The name of Isis is written with it, and she wears it on her head so that people know which goddess she is.',
      'With an eye it writes the name of Osiris, her husband. Scholars still disagree on what his name means.',
    ],
  },
  Q5: {
    read: 'Put after words for boxes and chests.',
    facts: [
      'Egyptian chests had two knobs, one on the lid and one on the box. A cord wound round both, with a lump of clay stamped over the knot, showed if anyone had looked inside.',
      'Tutankhamun was buried with some fifty. A few still had notes in ink saying what had been packed, which didn’t always match what was in them.',
    ],
  },
  Q7: {
    read: 'Often silent: put after words for fire, heat and cooking.',
    facts: [
      'The men who cut the royal tombs worked by lamps of fat, with wicks of twisted linen. Scribes counted the wicks that were handed out each day, and many of their counts survive.',
    ],
  },
  R4: {
    read: 'Read hetep: “offering”, and also “to be satisfied”, or “at peace”.',
    facts: [
      'It’s in the name of Amenhotep, “Amun is satisfied”, and of Imhotep, “who comes in peace”.',
      'A god was given meals each day in the temple. Once he’d had his fill, the food went to the priests.',
    ],
  },
  R8: {
    read: 'Read netjer: “god”.',
    facts: [
      'Poles with flags stood in front of temples. You can still see the slots for them in the walls at Karnak and Luxor.',
      'Three of them are “gods”: writing a thing three times was one way to say many.',
      'Natron, the salt that dried mummies, has this word in it. So do our natrium, and its symbol, Na.',
    ],
  },
  S5: {
    read: 'Read sekhemty: “the two powerful ones”.',
    facts: [
      'It’s the white crown of the south inside the red crown of the north. On the palette of Narmer the same king wears one on each side.',
      'For all the pictures of them, no white crown has ever been found, and nobody knows what they were made of.',
    ],
  },
  S12: {
    read: 'Read nebu: “gold”.',
    facts: [
      'The gods were said to have flesh of gold, bones of silver and hair of lapis lazuli.',
      'Silver has no sign of its own. It’s “white”, written with this one, and for a long time it was the rarer of the two.',
      'Kings gave collars of gold beads as a reward. Being given one was worth a scene on your tomb’s wall.',
    ],
  },
  S19: {
    read: 'Used in words for sealing, and for treasurers.',
    facts: [
      'The seal is a small carved cylinder. Rolled over wet clay, it printed its owner’s name. The king’s sealer was among the most powerful people in Egypt.',
      'The doors of the second shrine around Tutankhamun were tied shut with cord and sealed with clay. The knot was still unbroken when Howard Carter reached it, more than 3,200 years later.',
    ],
  },
  S20: {
    read: 'Read khetem: “seal”, and “to seal”.',
    facts: [
      'Few people could write, but anyone could own a seal. Pressed in clay, it said whose a thing was, and that nobody had opened it since.',
      'The guards of the Valley of the Kings had one that showed a jackal over nine bound captives. It’s stamped on Tutankhamun’s tomb.',
    ],
  },
  S24: {
    read: 'Read tjes: “knot”, “to tie”.',
    facts: [
      'To tie, to join and to put in order were one word. So it also stood for a saying: words tied together.',
      'Knots were magic. Spells say how many to tie in a cord, and what to say over each, before it’s worn against harm.',
    ],
  },
  S34: {
    read: 'Read ankh: “life”, and “to live”.',
    facts: [
      'Nobody knows for certain what it shows. A sandal strap is one old guess, and a knotted tie is another.',
      'It’s in the middle of Tut-ankh-amun, “living image of Amun”.',
      'A mirror was also called an ankh, and Tutankhamun had a mirror case in the shape of one.',
      'Egypt’s Christians kept it as a form of the cross.',
    ],
  },
  S38: {
    read: 'Read heqa: “ruler”, “to rule”.',
    facts: [
      'It began as a shepherd’s, and became a king’s. Tutankhamun’s coffins show him holding it, with the flail.',
      'He’s called “ruler of southern Heliopolis” in his cartouche. The crook there is this one.',
    ],
  },
  S42: {
    read: 'Read sekhem: “power”. Also kherep: “to be in charge of”.',
    facts: [
      'Officials are shown with one in hand on the walls of their tombs. It was used to direct the giving of offerings.',
      'Sekhmet, the goddess with a lion’s head, is “the powerful one”.',
    ],
  },
  U9: {
    read: 'Put after words for grain, and for measuring it.',
    facts: [
      'The usual measure, the heqat, held nearly five liters.',
      'Wages were grain, and so were taxes. Tombs show scribes at the heaps, counting the measures aloud and writing them down.',
    ],
  },
  U13: {
    read: 'Read heb: “to plough”. Also peret: “seed”.',
    facts: [
      'Ploughing began when the flood went down. The seed was thrown first, and animals trod it in.',
      'The year had three seasons: the flood, the growing and the harvest.',
    ],
  },
  U15: {
    read: 'Read tem: “to be complete”.',
    facts: [
      'It writes the name of Atum, the first of the gods, who made himself.',
      'Stone was moved on sledges. A tomb at Deir el-Bersha shows 172 men pulling a huge statue on one, while a man on its base pours water on the sand in front. Wet sand, tests have found, can halve the pull it takes.',
    ],
  },
  U17: {
    read: 'Read gereg: “to found”, “to set up”.',
    facts: [
      'New estates and towns were “founded” with this sign. In Egypt, that began with digging.',
      'One of the oldest pictures of a king, on the Scorpion macehead, has him with a hoe in his hands at the bank of a canal.',
    ],
  },
  U21: {
    read: 'Read setep: “to choose”.',
    facts: [
      'It’s in Setepenre, “chosen of Ra”, which is part of the throne name of Ramesses II and of many kings after him.',
      'Gods chose too. When a statue was carried out in its boat, people put questions to it, some written as two answers for it to pick from.',
    ],
  },
  U23: {
    read: 'Read ab, and also mer.',
    facts: [
      'Tomb builders’ chisels were copper or bronze, and belonged to the state. Scribes weighed them when they were handed out and again when they came back, so that nobody kept any metal.',
      'Copper won’t cut granite. That was pounded with balls of harder stone, and sawn and drilled with sand.',
    ],
  },
  U38: {
    read: 'Read mekhat: “balance”.',
    facts: [
      'In the hall of judgment a heart was weighed against the feather of Maat, who was truth and order. Anubis checked the scales, and Thoth wrote down the result.',
      'A heart that failed was eaten by Ammit: part crocodile, part lion, part hippopotamus. Its owner was gone for good.',
      'The dead also denied a long list of wrongs, and tampering with scales was one of them.',
    ],
  },
  V1: {
    read: 'Read shet: “a hundred”.',
    facts: [
      'Numbers were pictures too: a stroke is 1, a hobble for cattle 10, a coil of rope 100, a lotus 1,000, a finger 10,000 and a tadpole 100,000. A million is a god with his arms raised.',
      'There was no zero to hold a place, and none was needed. 300 is three coils.',
      'Fields were measured with a rope of a hundred cubits.',
    ],
  },
  V10: {
    read: 'Read shenu, from a word for encircling.',
    facts: [
      'It’s a loop of rope with its ends tied, round everything the sun goes round, and so round the king’s name.',
      '“Cartouche” is French for a gun cartridge, which is what it’s said to have looked like to Napoleon’s soldiers.',
      'It’s how hieroglyphs were read again. Scholars guessed that the rings held royal names, and those of Ptolemy and Cleopatra gave Champollion his first sounds.',
    ],
  },
  V12: {
    read: 'Put after words for tying, and for rolls of papyrus.',
    facts: [
      'A papyrus was rolled up, tied with a string, and the knot sealed with a lump of clay. Many of the lumps have outlived their papyri, and still have the weave of it on their backs.',
      'Scribes loved lists. Some are of everything there is, in order, from the sky and the stars down to cuts of meat.',
    ],
  },
  V17: {
    read: 'Read sa: “protection”.',
    facts: [
      'It’s a mat of papyrus that a herdsman carried over his shoulder, and put up against the weather. Some think that it was a life jacket for boatmen.',
      'Taweret, a hippopotamus who looked after mothers, rests her paw on one.',
    ],
  },
  V29: {
    read: 'Read sek: “to wipe”. Also wah: “to last”.',
    facts: [
      'Nobody knows why one sign wrote both.',
      'It’s in the word for “to perish” too. The stars around the pole, which never set, were “those that don’t know perishing”, and the dead hoped to join them.',
      'Ink came off papyrus with water, so a scribe could wipe a sheet and use it again. On some, the first text still shows.',
    ],
  },
  V33: {
    read: 'Often silent: put after words for linen, and for what’s kept in a bag.',
    facts: [
      'Linen was wealth. It was stored, stolen, handed down, and paid with.',
      'In a tomb at Beni Hasan, travelers from the east arrive with their children and donkeys. The text beside them counts 37, and says that they bring black eye paint.',
    ],
  },
  V39: {
    read: 'Read tyet.',
    facts: [
      'It looks like an ankh with its arms folded down, and nobody is sure what it shows: a knotted cloth or a belt, perhaps.',
      'The Book of the Dead has a spell to say over one of red jasper, to be put at the neck of the dead, so that Isis protects them.',
    ],
  },
  W1: {
    read: 'Read merhet: “oil”, “ointment”.',
    facts: [
      'Seven sacred oils were buried with the dead, each with its name on its jar or its place on a slab.',
      'Tutankhamun’s tomb was robbed twice not long after he was buried: first for metal, and then for the oils, which were as well worth the risk. The thieves’ finger marks are still inside some of the jars.',
    ],
  },
  W3: {
    read: 'Read heb, or put after it: “festival”.',
    facts: [
      'The temple of Ramesses III at Medinet Habu has a calendar of its festivals on an outside wall, with the offerings due at each. It’s among the longest inscriptions in hieroglyphs.',
      'At the festival of Opet, Amun went from Karnak to Luxor. It lasted 11 days under Thutmose III, and 27 under Ramesses III.',
    ],
  },
  W22: {
    read: 'Read henqet, “beer”, or silent: put after words for beer, jars and tribute.',
    facts: [
      'Wages were paid in bread and beer. Lists of who got how much, in loaves and jugs, survive from every period.',
      'At Abydos, a brewery from around 3000 BC could make some 22,000 liters at a time: beer for thousands of people.',
    ],
  },
  W24: {
    read: 'Read nu: a round pot.',
    facts: [
      'Three of them help spell Nun, the dark water there was before anything else.',
      'Nut, the sky, wears one on her head to spell her name. She swallowed the sun each evening and gave birth to it again each morning.',
    ],
  },
  Y1: {
    read: 'Often silent: put after words for what can’t be drawn.',
    facts: [
      'To know, to be great, truth: how do you draw them? Scribes spelled the word and ended it with a papyrus roll, as if to say “this is an idea”.',
      'The oldest roll ever found, about 5,000 years old, is blank. It was in the tomb of an official named Hemaka, perhaps for him to write on.',
      'The oldest with writing on it includes the logbook of Merer, who shipped stone for the Great Pyramid.',
    ],
  },
  Y3: {
    read: 'Read sesh: “to write”, and “scribe”.',
    facts: [
      'It’s a scribe’s kit: a palette with a cake of black ink and one of red, a pot for water, and a case of reeds.',
      'Black was for the text and red for headings. We still call a heading a rubric, from the Latin for red.',
      'A text copied out by generations of schoolboys goes through the miseries of every other trade, to show that a scribe’s is best.',
    ],
  },
  Y5: {
    read: 'Read men. It’s in many names for its sound.',
    facts: [
      'Senet was played for some three thousand years, on thirty squares, with sticks thrown in place of dice. Nobody knows the exact rules.',
      'It’s in Amun’s name, so it’s in Tutankhamun’s. He was buried with four or more sets.',
      'In time it was a game against death, and the prize was the next life.',
    ],
  },
  Y7: {
    read: 'Put after benet: “harp”.',
    facts: [
      'Harpers in tombs sing to the dead. One song says to enjoy the day, as nobody has come back to say what it’s like there.',
      'Egyptian music was never written down, as far as anyone can tell. We have the harps and the words, but none of the tunes.',
    ],
  },
  Y8: {
    read: 'Read sesheshet: “sistrum”.',
    facts: [
      'It’s a rattle, and its name is the sound it makes: say it aloud. It was thought to be like the rustle of papyrus, from which the goddess Hathor stepped.',
      'Its handle often has Hathor’s face, with the ears of a cow.',
      'It’s still played. Cantors shake one in the Ethiopian Orthodox Church today.',
    ],
  },
  Z9: {
    read: 'Often silent: put after words for breaking, dividing and crossing.',
    facts: [
      'By itself it was a number: a quarter.',
      'Akhenaten had the name of the god Amun chiseled off monuments all over Egypt, even where it was part of his own father’s name, Amenhotep. After he died, much the same was done to his.',
    ],
  },
};
