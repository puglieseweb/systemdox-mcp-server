Feature: An agent reads the journey map before it writes a test (docs-company ADR-264)
  The tool get_journeys gives an agent the journeys a file belongs to, the
  components they pass through, their budgets, and the standard's rules, so a
  new test gets a component and stays within its budget.

  Every scenario is @proposed until the pull request that builds it flips it
  to @built (ADR-201 §2.4). The contract is specs/changes/journey-based-testing/.

  @proposed
  Scenario: JBT-M-01 An agent asks which journeys a file belongs to and is told them, with their components
    Given the workspace's journey "phone-call" passes through "voice_lex" in "acme/api"
    When an agent asks get_journeys about "acme/api:backend/functions/voice_lex/handler.py"
    Then it is told the journey "phone-call" and the component "voice_lex" with its paths

  @proposed
  Scenario: JBT-M-02 An agent reads a journey's budget, its last time and the standard before writing a test
    Given the journey "phone-call" has a target of 100 seconds and its last whole run took 75
    When an agent asks get_journeys about the journey "phone-call"
    Then it is told 75 seconds of 100
    And it is told that a new test must run a component's code or name its component
