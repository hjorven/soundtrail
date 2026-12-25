/** Part of every test bundle (run.mjs): the web app gets the lines of its language the same way, before anything else loads. */
import { DE } from "../src/shared/i18n/de";
import { ES } from "../src/shared/i18n/es";
import { FR } from "../src/shared/i18n/fr";
import { LANG, setLines } from "../src/shared/i18n/i18n";
import { IT } from "../src/shared/i18n/it";
import { NL } from "../src/shared/i18n/nl";
import { PL } from "../src/shared/i18n/pl";
import { PT } from "../src/shared/i18n/pt";

setLines({ en: {}, de: DE, es: ES, fr: FR, it: IT, nl: NL, pl: PL, pt: PT }[LANG]);
