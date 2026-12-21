@UC-FACTORY-001
Feature: Find a job and inspect its files

  Scenario: Open an in-scope card and confirm approval
    Given a waiting job and a job in another epic
    When I open the waiting card
    Then I see the spec and issue command but no unrelated card
    When I press approve
    Then approval has not been submitted
    When I confirm
    Then only that job is approved
