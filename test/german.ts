/** Part of every test bundle (run.mjs): the web app gets its German lines the same way, before anything else loads. */
import { DE } from "../src/shared/i18n/de";
import { setGerman } from "../src/shared/i18n/i18n";

setGerman(DE);
