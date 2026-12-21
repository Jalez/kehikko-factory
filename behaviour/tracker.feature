@UC-FACTORY-005
Feature: Map an issue to a board

  Scenario: Confirm a mapping before moving a linked issue
    Given a linked issue and a suggested mapping
    Then the suggestion alone moves nothing
    When I confirm the mapping
    Then the issue can move to Todo once
