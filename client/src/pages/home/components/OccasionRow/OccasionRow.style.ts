import { ButtonBase } from "@mui/material";
import { alpha, styled } from "@mui/material/styles";
import { pageGutter } from "../../../../common/layout";

/** Room above and below the cards, so a card's hover preview isn't clipped by the scroller. */
const PREVIEW_ROOM_TOP = 32;
const PREVIEW_ROOM_BOTTOM = 56;

export const Section = styled("section")(({ theme }) => ({
  paddingTop: theme.spacing(3),
}));

export const Heading = styled("div")({
  margin: `0 ${pageGutter}`,
});

export const Row = styled("div")({
  position: "relative",
  "&:hover > button, & > button:focus-visible": { opacity: 1 },
});

/**
 * How many cards fit across, by screen width. The fraction on a phone
 * shows the edge of the next card, which says "swipe".
 */
export const Scroller = styled("div")(({ theme }) => ({
  "--per": 2.3,
  [theme.breakpoints.up(480)]: { "--per": 3.2 },
  [theme.breakpoints.up(760)]: { "--per": 4 },
  [theme.breakpoints.up(1000)]: { "--per": 5 },
  [theme.breakpoints.up(1280)]: { "--per": 6 },
  [theme.breakpoints.up(1600)]: { "--per": 7 },
  display: "flex",
  gap: theme.spacing(2),
  overflowX: "auto",
  padding: `${PREVIEW_ROOM_TOP}px ${pageGutter} ${PREVIEW_ROOM_BOTTOM}px`,
  scrollSnapType: "x mandatory",
  scrollPaddingInline: pageGutter,
  scrollbarWidth: "none",
  "&::-webkit-scrollbar": { display: "none" },
  "& > *": {
    flex: `0 0 calc((100% - (var(--per) - 1) * ${theme.spacing(2)}) / var(--per))`,
    minWidth: 0,
    scrollSnapAlign: "start",
  },
}));

export const Arrow = styled(ButtonBase, {
  shouldForwardProp: (prop) => prop !== "side",
})<{ side: "left" | "right" }>(({ theme, side }) => ({
  position: "absolute",
  top: PREVIEW_ROOM_TOP,
  bottom: PREVIEW_ROOM_BOTTOM,
  [side]: 0,
  zIndex: 5,
  width: `max(44px, ${pageGutter})`,
  borderRadius: side === "left" ? "0 10px 10px 0" : "10px 0 0 10px",
  backgroundColor: alpha(theme.palette.background.default, 0.66),
  color: theme.palette.text.primary,
  opacity: 0,
  transition: theme.transitions.create("opacity", { duration: 150 }),
  "& svg": { fill: "none", stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "round" },
  "&:hover svg": { transform: "scale(1.3)" },
  "@media (hover: none)": { display: "none" },
}));
