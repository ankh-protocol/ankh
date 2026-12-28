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
  D21: {
    read: 'Read er: “mouth”, and the sound r.',
    facts: [
      'It’s the r in Cleopatra’s cartouche.',
      'It also wrote fractions. A mouth over a number meant “one part in”, so a mouth over a ten was a tenth.',
      'Before burial, a priest touched a mummy’s lips with an adze in the Opening of the Mouth, so that the dead could eat, breathe and speak.',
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
  D46: {
    read: 'Read djeret: “hand”, and the sound d.',
    facts: [
      'In Cleopatra’s cartouche it writes the t, where Ptolemy’s has a loaf of bread. Champollion had to see that two signs could write one sound before the names would agree.',
      'After a battle, soldiers of the New Kingdom handed in the severed right hands of the enemy to be counted, and were paid in gold. One of them, Ahmose son of Ibana, listed his on the wall of his tomb.',
      'In 2011 archaeologists found pits of such hands in front of a throne room at Avaris.',
    ],
  },
  D54: {
    read: 'Often silent: put after a word to show that it moves.',
    facts: [
      'Come, go, run, enter and hurry all end in these legs. Readers needed the hint, as words were written without vowels and with no spaces between them.',
      'Turned to walk the other way, they end words for going back.',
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
  G5: {
    read: 'Read Hor: the god Horus.',
    facts: [
      'Every king was Horus on earth. The first kings’ names were written in a picture of a palace with this falcon standing on it, long before there were cartouches.',
      'His eyes were said to be the sun and the moon.',
      'Falcons were mummified as gifts to the gods, and filled whole galleries under Saqqara.',
    ],
  },
  G39: {
    read: 'Read sa: “son”.',
    facts: [
      'Nothing about the duck means “son”. The two words shared their consonants, and a duck is easier to draw.',
      'A duck beside a sun reads “Son of Ra”. Look for the pair just before a cartouche: it introduces the name the king was born with.',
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
  M12: {
    read: 'Read kha: “a thousand”.',
    facts: [
      'Tombs ask those who pass to wish the dead “a thousand of bread, a thousand of beer”. Saying it aloud was enough to provide it.',
      'The lotus of the Nile is a water lily. It opens in the morning and shuts later in the day, so it stood for rebirth.',
    ],
  },
  N5: {
    read: 'Read Ra: the sun and its god. Also “day”.',
    facts: [
      'In a king’s name the sun is written first and read last, out of respect. Nebkheperure begins with Ra on the stone.',
      'The year had twelve months of thirty days, and five days left over: the birthdays of Osiris, Horus, Seth, Isis and Nephthys.',
      'With no leap day, the calendar slipped against the seasons by a day every four years.',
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
  O32: {
    read: 'Read seba: “gateway”.',
    facts: [
      'The words for “star” and “gateway” had the same consonants, so scribes often spelled this one with a star.',
      'Each morning a priest broke the clay seal on a god’s shrine, opened its doors, and greeted the statue inside.',
    ],
  },
  O49: {
    read: 'Read niut: “town”.',
    facts: [
      'It’s a map: a round wall, with streets crossing inside. It follows the names of towns, and of Egypt itself.',
      'Thebes was so great that people just called it “the City”. The Bible’s name for it, No, comes from this word.',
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
  Q5: {
    read: 'Put after words for boxes and chests.',
    facts: [
      'Egyptian chests had two knobs, one on the lid and one on the box. A cord wound round both, with a lump of clay stamped over the knot, showed if anyone had looked inside.',
      'Tutankhamun was buried with some fifty. A few still had notes in ink saying what had been packed, which didn’t always match what was in them.',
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
  S34: {
    read: 'Read ankh: “life”, and “to live”.',
    facts: [
      'Nobody knows for certain what it shows. A sandal strap is one old guess, and a knotted tie is another.',
      'It’s in the middle of Tut-ankh-amun, “living image of Amun”.',
      'A mirror was also called an ankh, and Tutankhamun had a mirror case in the shape of one.',
      'Egypt’s Christians kept it as a form of the cross.',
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
  Y8: {
    read: 'Read sesheshet: “sistrum”.',
    facts: [
      'It’s a rattle, and its name is the sound it makes: say it aloud. It was thought to be like the rustle of papyrus, from which the goddess Hathor stepped.',
      'Its handle often has Hathor’s face, with the ears of a cow.',
      'It’s still played. Cantors shake one in the Ethiopian Orthodox Church today.',
    ],
  },
};
