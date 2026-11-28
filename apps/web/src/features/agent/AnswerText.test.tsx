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
});
