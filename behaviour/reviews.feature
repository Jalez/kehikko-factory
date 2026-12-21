@UC-FACTORY-004
Feature: Review a pinned change

  Scenario: Accept a proposed checklist and release the draft
    Given a gathered change without a checklist
    When the planner proposes a checklist
    Then planning waits for my answer
    When I accept the checklist
    And a reviewer raises a risk
    Then the adversary gets a turn
    When the adversary concedes and the judge drafts the review
    Then the draft waits for me
    When I send it
    Then the review is sent
