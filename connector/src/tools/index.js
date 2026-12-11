import { thumbnailTools } from "./thumbnails.js";
import { photoTools } from "./photos.js";
import { newsletterTools } from "./newsletter.js";

// The complete list. Tools that send to subscribers, delete, change settings or publish do not exist here.
export const TOOLS = [thumbnailTools[0], ...photoTools, ...thumbnailTools.slice(1), ...newsletterTools];
