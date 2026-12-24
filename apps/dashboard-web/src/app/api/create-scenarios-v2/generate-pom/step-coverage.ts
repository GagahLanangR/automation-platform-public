function hasRealImplementation(block: string): boolean {
  return block.split(/\r?\n/).some(
    (line) => line.trim() && !line.trim().startsWith('#') && line.trim() !== 'pass',
  );
}

export type StepCoverageReport = {
  passed: boolean;
  markerCount: number;
  expectedCount: number;
  failureReason?: string;
  failedStepIndex?: number;
};

export function getStepCoverageReport(
  pageObjectContent: string,
  selectedSteps: unknown[],
): StepCoverageReport {
  if (!Array.isArray(selectedSteps) || selectedSteps.length < 1) {
    return { passed: false, markerCount: 0, expectedCount: 0, failureReason: 'no_steps' };
  }

  const markers = Array.from(pageObjectContent.matchAll(/^\s*#\s*Step\s+(\d+)\s*:/gim));
  const expectedCount = selectedSteps.length;

  if (markers.length !== expectedCount) {
    return {
      passed: false,
      markerCount: markers.length,
      expectedCount,
      failureReason: 'marker_count_mismatch',
    };
  }

  const actionTokens: Record<string, string[]> = {
    click: ['.click('],
    dbl_click: ['.dblclick('],
    right_click: ['.click('],
    hover: ['.hover('],
    scroll: ['.scroll_into_view_if_needed(', '.evaluate(', 'scrollIntoView'],
    drag_and_drop: ['.drag_to('],
    fill_data: ['.fill(', '.type('],
    clear_text: ['.clear(', '.fill("")'],
    press_key: ['.press('],
    select_dropdown: ['.select_option('],
    check: ['.check('],
    uncheck: ['.uncheck('],
    assert_visible: ['to_be_visible(', '.wait_for(', 'is_visible('],
    assert_hidden: ['to_be_hidden(', 'is_hidden('],
    assert_text: ['to_contain_text(', 'to_have_text(', 'inner_text(', 'text_content('],
    assert_attribute: ['to_have_attribute(', 'get_attribute('],
    assert_enabled: ['to_be_enabled(', 'is_enabled('],
    assert_checked: ['to_be_checked(', 'is_checked('],
    wait_elem: ['.wait_for(', 'to_be_visible(', 'to_be_enabled('],
    handle_alert: ['.once("dialog"', ".once('dialog'", 'on("dialog"', "on('dialog'"],
    extract_text: ['.inner_text(', '.text_content('],
    upload_file: ['.set_input_files('],
    sleep: ['sleep(', 'time.sleep('],
    screenshot: ['.take_screenshot(', '.screenshot('],
    navigate_to: ['.goto('],
    expect_navigation: ['wait_for_url(', 'wait_for_load_state('],
    assert_url: ['to_have_url(', 'wait_for_url(', 'self.page.url'],
  };

  for (let index = 0; index < markers.length; index++) {
    const marker = markers[index];
    if (Number(marker[1]) !== index + 1 || marker.index === undefined) {
      return {
        passed: false,
        markerCount: markers.length,
        expectedCount,
        failureReason: 'non_sequential_numbering',
        failedStepIndex: index,
      };
    }

    // Start AFTER the marker's own line so its description text (e.g. "# Step 1: sleep")
    // is never mistaken for the step's implementation.
    const markerLineEnd = pageObjectContent.indexOf('\n', marker.index + marker[0].length);
    const blockStart = markerLineEnd === -1 ? pageObjectContent.length : markerLineEnd + 1;
    const blockEnd = markers[index + 1]?.index ?? pageObjectContent.length;
    const implementation = pageObjectContent.slice(blockStart, blockEnd);

    const step = selectedSteps[index] && typeof selectedSteps[index] === 'object'
      ? selectedSteps[index] as Record<string, unknown>
      : {};
    const action = typeof step.action === 'string' ? step.action : '';
    const requiredTokens = actionTokens[action];

    const hasExpectedToken = requiredTokens
      ? requiredTokens.some((token) => implementation.includes(token))
      : false;

    // Accept if expected token found OR if any real (non-comment, non-pass) code exists.
    // This handles AI using different-but-equivalent Playwright API variants.
    if (!hasExpectedToken && !hasRealImplementation(implementation)) {
      return {
        passed: false,
        markerCount: markers.length,
        expectedCount,
        failureReason: `empty_implementation_step_${index + 1}`,
        failedStepIndex: index,
      };
    }
  }

  return { passed: true, markerCount: markers.length, expectedCount };
}

export function hasCompleteSelectedStepCoverage(
  pageObjectContent: string,
  selectedSteps: unknown[],
): boolean {
  return getStepCoverageReport(pageObjectContent, selectedSteps).passed;
}
