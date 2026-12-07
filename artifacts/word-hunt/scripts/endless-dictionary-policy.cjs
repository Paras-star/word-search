// Family-friendly policy additions to SCOWL's four taboo lists. Exact entries
// are excluded; roots below also cover only attested inflections in the sources.
// Do not exclude a normal common noun merely because it can also be a name.
module.exports = {
  scowlPrimaryLevel: 55,
  scowlSupplementLevel: 70,
  enableCorroborationLevel: 60,
  categories: [
    'english', 'american', 'british', 'british_z',
    'variant_1', 'british_variant_1',
  ],
  excludedWords: [
    'adolf', 'allah', 'jesus', 'christ', 'satan', 'lucifer',
    'nazi', 'nazis', 'gestapo', 'hitler', 'aryan', 'aryans',
    'porn', 'porno', 'pornos', 'porny', 'hentai',
    'orgasm', 'orgasms', 'orgasmic', 'orgies', 'orgy',
    'erotica', 'erotic', 'erotism', 'fetish', 'fetishes',
    'dildo', 'dildos', 'dildoes', 'vibrator', 'bondage',
    'rape', 'rapes', 'raped', 'raping', 'rapist', 'rapists',
    'suicide', 'suicides', 'suicidal',
    'incest', 'incests',
    'semen', 'sperm', 'cum', 'cums', 'cumming',
    'blowjob', 'blowjobs', 'handjob', 'handjobs',
    'rimjob', 'rimjobs', 'molest', 'molests', 'molested',
    'sodomy', 'sodomise', 'sodomize', 'sodomist',
    'pimp', 'pimps', 'pimped', 'pimping',
    'hooker', 'hookers', 'brothel', 'brothels',
    'xxx', 'http', 'https', 'www', 'html', 'xml',
    'dvd', 'dvds', 'cds', 'cpu', 'cpus', 'fbi', 'cia', 'usa', 'uk',
    'john', 'johns',
    // Exact spellings only: a prefix rule here would wrongly remove SPICY,
    // SPICIER, SPICIEST and SPICING, which are ordinary English words.
    'spic', 'spics',
  ],
  excludedRoots: [
    'fuck', 'shit', 'cunt', 'nigger', 'nigga', 'kike',
    'chink', 'gook', 'wetback', 'wop', 'dago', 'coon', 'paki',
    'fag', 'faggot', 'fagot', 'dyke', 'tranny', 'retard',
    'bitch', 'bastard', 'asshole', 'arsehole', 'bullshit',
    'motherfuck', 'cock', 'dick', 'prick', 'twat', 'wank',
    'whore', 'slut', 'bugger', 'bimbo', 'jism', 'jizz',
  ],
};
