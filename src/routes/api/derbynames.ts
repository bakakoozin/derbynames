import { GET as list, POST as submit } from "~/features/derbynames/derbynames";
import { legacyWrite } from "~/features/http";

export const GET = list;
export const POST = legacyWrite(submit);
