Feature: Prompt templates are listed briefly, read one at a time, edited and deleted over MCP
  An agent finds the template it needs from a short list, reads that one in
  full, and changes or removes it itself, instead of adding a second copy or
  asking a person to open the console. The contract is
  specs/changes/edit-prompt-templates-over-mcp/contract.md.

  Every scenario is @proposed until the pull request that builds it flips it
  to @built (ADR-201 §2.4).

  @built
  Scenario: TPL-M-01 An agent lists the templates without their prompts
    Given the workspace has a review template and two Playwright setup templates
    When an agent lists the prompt templates
    Then each template is shown on one line with its id, its name, its description and when it last changed
    And no template's prompt is in the answer

  @built
  Scenario: TPL-M-02 An agent narrows the list by words or by a tag
    Given the workspace has a review template and two Playwright setup templates tagged "playwright-setup"
    When an agent lists the templates whose name or description says "PLAYWRIGHT"
    Then only the two Playwright setup templates are listed, out of the three
    And listing the templates tagged "playwright-setup" lists the same two

  @built
  Scenario: TPL-M-03 An agent asks for every template in full
    Given the workspace has a template whose prompt holds a code block
    When an agent lists the prompt templates in full
    Then each template is shown with its id and its whole prompt, the code block included

  @built
  Scenario: TPL-M-04 An agent reads one template in full by its id
    Given the workspace has a review template that was changed once
    When an agent reads that template by its id
    Then it sees the template's name, description, prompt, when it was created and when it last changed
    And it sees that one earlier version is kept

  @built
  Scenario: TPL-M-05 An agent changes only a template's description
    Given the workspace has a review template
    When an agent gives that template a new description by its id
    Then the template has the new description the next time any session reads it
    And its name and its prompt are as they were

  @built
  Scenario: TPL-M-06 An agent renames a template
    Given the workspace has a review template
    When an agent gives that template a new name by its id
    Then the template is listed under the new name, with the same id

  @built
  Scenario: TPL-M-07 An agent rewrites a template's prompt
    Given the workspace has a review template
    When an agent gives that template a new prompt by its id
    Then reading the template shows the new prompt
    And the answer to the change does not repeat the prompt

  @built
  Scenario: TPL-M-08 An agent groups alternatives under a tag
    Given the workspace has two Playwright setup templates without tags
    When an agent tags both of them "playwright-setup"
    Then listing the templates tagged "playwright-setup" lists both, and only them

  @built
  Scenario: TPL-M-09 An agent undoes a change
    Given the workspace has a review template whose prompt an agent rewrote
    When an agent reads the version before the rewrite and saves its prompt again
    Then the template's prompt is the one from before the rewrite

  @built
  Scenario: TPL-M-10 A change made from an out-of-date read is refused
    Given an agent read a review template, and someone changed it after that
    When the agent changes the template, saying which version it read
    Then it is told the template changed since it was read, and which version it is at now
    And the template keeps the other change

  @built
  Scenario: TPL-M-11 An agent deletes a template
    Given the workspace has a review template that is no longer used
    When an agent deletes that template by its id
    Then it is told the name and the id of the template it deleted
    And no session sees that template any more, in the list or by its id

  @built
  Scenario: TPL-M-12 A template the workspace does not have is refused
    When an agent reads, changes or deletes a template the workspace does not have
    Then it is told there is no such template in this workspace
    And no template changes

  @built
  Scenario: TPL-M-13 A change with nothing to change is refused before anything is sent
    When an agent asks to change a template but gives no new name, description, prompt or tags
    Then it is told what it can give
    And nothing is sent to SystemDox

  @built
  Scenario: TPL-M-14 A blank name, a blank prompt or a bad tag is refused before anything is sent
    When an agent gives a template a blank name, a blank prompt, or a tag with capital letters
    Then each time it is told what is wrong
    And nothing is sent to SystemDox

  @built
  Scenario: TPL-M-15 A connection that may only read cannot change templates
    Given an agent connected with read access
    When it looks at the tools it is offered
    Then it can list and read prompt templates
    And it is offered no tool that creates, changes or deletes one
