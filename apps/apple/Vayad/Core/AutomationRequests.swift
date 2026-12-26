import Foundation

// Kept apart from the plan itself, so that tools/verify_apple_reminders.py can compile the plan without an account.
extension AccountService {
    /// The plan Vayad starts with. Nothing in it runs until the owner approves it.
    func starterRule(_ grant: Grant) async throws -> AutomationRule {
        try await vayad(.get, "/api/v1/automation/group-collection/template", grant: grant)
    }

    func tryOut(_ trial: AutomationTrial, grant: Grant) async throws -> AutomationForecast {
        let answer: ForecastAnswer = try await vayad(.post, "/api/v1/automation/preview", grant: grant, body: trial)
        return try AutomationForecast(answer, for: trial.rule)
    }
}
