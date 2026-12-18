import { GET as confirm } from "~/features/derbynames/confirm";
import { legacyWrite } from "~/features/http";

export const GET = legacyWrite(confirm);
