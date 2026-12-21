@UC-FACTORY-002
Feature: Decide when to review again

  Scenario: Wait until all discussions are resolved
    Given an open discussion three hours after a push
    Then the review is not due
    When the author resolves the last point
    Then another review is due
