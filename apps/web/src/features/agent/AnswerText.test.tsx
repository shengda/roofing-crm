import { render } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { AnswerText } from "./AnswerText.tsx";

describe("AnswerText", () => {
  test("renders bold, lists and paragraphs, never raw HTML", () => {
    const { container } = render(
      <AnswerText
        text={
          "There are **869** permits.\n\n- 1515 NE 2 ST: open `8.8` years\n- 3839 SW 6 ST\n\n<b>x</b> done"
        }
      />,
    );
    expect(container.querySelector("strong")).toHaveTextContent("869");
    expect(container.querySelectorAll("ul > li")).toHaveLength(2);
    expect(container.querySelector("code")).toHaveTextContent("8.8");
    expect(container.textContent).not.toContain("**");
    expect(container.querySelector("b")).toBeNull();
    expect(container.textContent).toContain("<b>x</b> done");
  });

  test("a numbered list keeps counting across indented sub-bullets and blank lines", () => {
    const { container } = render(
      <AnswerText
        text={
          "Top leads:\n\n1. **1515 NE 2 ST**\n   - open 8 years\n   - roof 52 years\n\n2. 3839 SW 6 ST\n3. 700 NW 9 AVE\n\nDone."
        }
      />,
    );
    const lists = container.querySelectorAll(":scope > div > ol");
    expect(lists).toHaveLength(1);
    expect(lists[0]!.querySelectorAll(":scope > li")).toHaveLength(3);
    expect(lists[0]!.querySelectorAll(":scope > li:first-child > ul > li")).toHaveLength(2);
    expect(container.querySelectorAll("p")).toHaveLength(2);
  });

  test("a list that starts at a later number keeps that number", () => {
    const { container } = render(<AnswerText text={"4. fourth\n5. fifth"} />);
    expect(container.querySelector("ol")).toHaveAttribute("start", "4");
  });
});
