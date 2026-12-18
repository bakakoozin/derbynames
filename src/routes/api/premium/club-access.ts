import { POST as requestAccess } from "~/features/admin/club-access";
import { legacyWrite } from "~/features/http";

export const POST = legacyWrite(requestAccess);
