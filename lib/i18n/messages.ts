// Every locale's messages. Server only: client components get theirs through I18nProvider.
import enCommon from '@/messages/en/common.json';
import enHome from '@/messages/en/home.json';
import enPlan from '@/messages/en/plan.json';
import enProfile from '@/messages/en/profile.json';
import enGames from '@/messages/en/games.json';
import enPuzzles from '@/messages/en/puzzles.json';
import enMemory from '@/messages/en/memory.json';
import enPlay from '@/messages/en/play.json';
import enBlindfold from '@/messages/en/blindfold.json';
import enMasters from '@/messages/en/masters.json';
import enSettings from '@/messages/en/settings.json';
import enAbout from '@/messages/en/about.json';
import enCoach from '@/messages/en/coach.json';
import enJokes from '@/messages/en/jokes.json';
import enLearn from '@/messages/en/learn.json';
import enReport from '@/messages/en/report.json';
import enPrep from '@/messages/en/prep.json';
import enGuide from '@/messages/en/guide.json';
import enOpenings from '@/messages/en/openings.json';
import enComic from '@/messages/en/comic.json';
import enOtto from '@/messages/en/otto.json';
import ruCommon from '@/messages/ru/common.json';
import ruHome from '@/messages/ru/home.json';
import ruPlan from '@/messages/ru/plan.json';
import ruProfile from '@/messages/ru/profile.json';
import ruGames from '@/messages/ru/games.json';
import ruPuzzles from '@/messages/ru/puzzles.json';
import ruMemory from '@/messages/ru/memory.json';
import ruPlay from '@/messages/ru/play.json';
import ruBlindfold from '@/messages/ru/blindfold.json';
import ruMasters from '@/messages/ru/masters.json';
import ruSettings from '@/messages/ru/settings.json';
import ruAbout from '@/messages/ru/about.json';
import ruCoach from '@/messages/ru/coach.json';
import ruJokes from '@/messages/ru/jokes.json';
import ruLearn from '@/messages/ru/learn.json';
import ruReport from '@/messages/ru/report.json';
import ruPrep from '@/messages/ru/prep.json';
import ruGuide from '@/messages/ru/guide.json';
import ruOpenings from '@/messages/ru/openings.json';
import ruComic from '@/messages/ru/comic.json';
import ruOtto from '@/messages/ru/otto.json';
import deCommon from '@/messages/de/common.json';
import deHome from '@/messages/de/home.json';
import dePlan from '@/messages/de/plan.json';
import deProfile from '@/messages/de/profile.json';
import deGames from '@/messages/de/games.json';
import dePuzzles from '@/messages/de/puzzles.json';
import deMemory from '@/messages/de/memory.json';
import dePlay from '@/messages/de/play.json';
import deBlindfold from '@/messages/de/blindfold.json';
import deMasters from '@/messages/de/masters.json';
import deSettings from '@/messages/de/settings.json';
import deAbout from '@/messages/de/about.json';
import deCoach from '@/messages/de/coach.json';
import deJokes from '@/messages/de/jokes.json';
import deLearn from '@/messages/de/learn.json';
import deReport from '@/messages/de/report.json';
import dePrep from '@/messages/de/prep.json';
import deGuide from '@/messages/de/guide.json';
import deOpenings from '@/messages/de/openings.json';
import deComic from '@/messages/de/comic.json';
import deOtto from '@/messages/de/otto.json';
import esCommon from '@/messages/es/common.json';
import esHome from '@/messages/es/home.json';
import esPlan from '@/messages/es/plan.json';
import esProfile from '@/messages/es/profile.json';
import esGames from '@/messages/es/games.json';
import esPuzzles from '@/messages/es/puzzles.json';
import esMemory from '@/messages/es/memory.json';
import esPlay from '@/messages/es/play.json';
import esBlindfold from '@/messages/es/blindfold.json';
import esMasters from '@/messages/es/masters.json';
import esSettings from '@/messages/es/settings.json';
import esAbout from '@/messages/es/about.json';
import esCoach from '@/messages/es/coach.json';
import esJokes from '@/messages/es/jokes.json';
import esLearn from '@/messages/es/learn.json';
import esReport from '@/messages/es/report.json';
import esPrep from '@/messages/es/prep.json';
import esGuide from '@/messages/es/guide.json';
import esOpenings from '@/messages/es/openings.json';
import esComic from '@/messages/es/comic.json';
import esOtto from '@/messages/es/otto.json';
import type { Locale } from './config';

// Area files share one key space: prefix keys with the area (nav, home) so they never collide. Unquoted: route-keys.mjs reads a quoted prefix as a use.
const en = { ...enCommon, ...enHome, ...enPlan, ...enProfile, ...enGames, ...enPuzzles, ...enMemory, ...enPlay, ...enBlindfold, ...enMasters, ...enSettings, ...enAbout, ...enCoach, ...enJokes, ...enLearn, ...enReport, ...enPrep, ...enGuide, ...enOpenings, ...enComic, ...enOtto };

export type Messages = typeof en;
export type Catalog = Partial<Record<string, string>>;

export const MESSAGES: Record<Locale, Catalog> & { en: Messages } = {
  en,
  ru: { ...ruCommon, ...ruHome, ...ruPlan, ...ruProfile, ...ruGames, ...ruPuzzles, ...ruMemory, ...ruPlay, ...ruBlindfold, ...ruMasters, ...ruSettings, ...ruAbout, ...ruCoach, ...ruJokes, ...ruLearn, ...ruReport, ...ruPrep, ...ruGuide, ...ruOpenings, ...ruComic, ...ruOtto },
  de: { ...deCommon, ...deHome, ...dePlan, ...deProfile, ...deGames, ...dePuzzles, ...deMemory, ...dePlay, ...deBlindfold, ...deMasters, ...deSettings, ...deAbout, ...deCoach, ...deJokes, ...deLearn, ...deReport, ...dePrep, ...deGuide, ...deOpenings, ...deComic, ...deOtto },
  es: { ...esCommon, ...esHome, ...esPlan, ...esProfile, ...esGames, ...esPuzzles, ...esMemory, ...esPlay, ...esBlindfold, ...esMasters, ...esSettings, ...esAbout, ...esCoach, ...esJokes, ...esLearn, ...esReport, ...esPrep, ...esGuide, ...esOpenings, ...esComic, ...esOtto },
};
