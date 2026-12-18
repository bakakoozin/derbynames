import { POST as rpc } from "~/features/derbynames/rpc";
import { legacyWrite } from "~/features/http";

export const POST = legacyWrite(rpc);
