import { A, useLocation } from "@solidjs/router";

type MenuLinkProps = {
  text: string;
  link: string;
  external?: boolean;
  onClick?: () => void;
};

type Link = {
  pathname: string;
  text: string;
  link: string;
  regex: RegExp;
  onClick?: () => void;
};

function ExtLink({ text, link, pathname, regex, onClick }: Link) {
  return (
    <a
      href={link}
      target="_blank"
      onClick={onClick}
      class="btn transition-transform data-[current='true']:translate-x-2 data-[current='true']:border-dn-500 data-[current='true']:text-dn-500 data-[current='true']:bg-dn-100"
      data-current={!!pathname.match(regex)}
      rel="noopener"
    >
      {text}
    </a>
  );
}

function IntLink(props: Link) {
  return (
    <A
      href={props.link}
      onClick={props.onClick}
      class="btn transition-transform data-[current='true']:translate-x-2 data-[current='true']:border-dn-500 data-[current='true']:text-dn-500 data-[current='true']:bg-dn-100"
      data-current={
        props.link === "/"
          ? props.pathname === "/"
          : !!props.pathname.match(props.regex)
      }
    >
      {props.text}
    </A>
  );
}

export function MenuLink(props: MenuLinkProps) {
  const location = useLocation();
  const pathname = () => location.pathname + (props.link.includes("?") ? location.search : "");
  const regex = new RegExp("^" + props.link.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:/|$)");

  if (props.external)
    return <ExtLink {...props} pathname={pathname()} regex={regex} />;

  return <IntLink {...props} pathname={pathname()} regex={regex} />;
}
