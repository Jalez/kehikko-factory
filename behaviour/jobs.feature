@UC-FACTORY-003
Feature: Build and decide what lands

  Scenario: Choose reviewers and fix only required points
    Given I start a dark mode job
    When I accept the spec and plan and build on a separate branch
    Then security and tests review the build
    When security objects and the judge requires one fix after counterargument
    Then round two asks only for the security fix

  Scenario: Keep control when main moves
    Given a built job
    When the panel approves it
    Then the job waits for me without merging
    When I approve and main conflicts
    Then the board returns it to me

  Scenario: Return work and resume with next
    Given a built job
    When the panel approves it
    And I send it back from the board
    Then the note waits and approval is blocked
    When another session resumes it
    Then the second build starts

  Scenario: Allow automatic merge for this project
    Given a built job
    And I enable judge merges
    When the panel approves it
    Then the judge requests a merge
    When the merge succeeds
    Then the job is merged
