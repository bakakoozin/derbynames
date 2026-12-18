import { GET as history, POST as requestAccess } from "~/features/derbynames/rename-history";
import { legacyWrite } from "~/features/http";

export const GET = legacyWrite(history);
export const POST = legacyWrite(requestAccess);
