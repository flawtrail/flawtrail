scoutsuite_results =
{
  "account_id": "123456789012",
  "all_services": false,
  "environment": "default",
  "last_run": {
    "cmd": null,
    "ruleset_name": "default",
    "time": "2026-03-02 08:00:00+0100",
    "version": "5.14.0"
  },
  "provider_code": "aws",
  "provider_name": "Amazon Web Services",
  "services": {
    "ec2": {
      "findings": {
        "ec2-example-snapshot-encrypted": {
          "checked_items": 9,
          "compliance": null,
          "dashboard_name": "Rules",
          "description": "Snapshot Not Encrypted",
          "flagged_items": 0,
          "items": [],
          "level": "warning",
          "path": "x",
          "rationale": "Some text.",
          "references": [],
          "remediation": null,
          "service": "EC2"
        },
        "ec2-instance-with-example-secret": {
          "checked_items": 9,
          "compliance": null,
          "dashboard_name": "Rules",
          "description": "Potential Secret in Instance User Data",
          "flagged_items": 1,
          "items": [
            "ec2.regions.eu-north-1.vpcs.vpc-1.instances.i-0a1b.user_data_secrets"
          ],
          "level": "danger",
          "path": "x",
          "rationale": "Some text.",
          "references": [],
          "remediation": null,
          "service": "EC2"
        },
        "ec2-security-group-opens-example-port": {
          "checked_items": 9,
          "compliance": null,
          "dashboard_name": "Rules",
          "description": "Security Group Opens Example Port to All",
          "flagged_items": 3,
          "items": [
            "ec2.regions.eu-north-1.vpcs.vpc-1.security_groups.sg-1.rules.ingress.protocols.TCP.ports.22.cidrs.0.CIDR",
            "ec2.regions.eu-north-1.vpcs.vpc-1.security_groups.sg-2.rules.ingress.protocols.TCP.ports.22.cidrs.0.CIDR",
            "ec2.regions.eu-west-1.vpcs.vpc-9.security_groups.sg-1.rules.ingress.protocols.TCP.ports.22.cidrs.1.CIDR"
          ],
          "level": "danger",
          "path": "x",
          "rationale": "<b>The port</b> is open to the internet.<br><br>See <a href=\"https://docs.cloud.example/groups\">the guide</a>.",
          "references": [
            "https://docs.cloud.example/ports"
          ],
          "remediation": "Limit it to known addresses.",
          "service": "EC2"
        }
      },
      "regions": {
        "eu-north-1": {
          "id": "eu-north-1",
          "name": "eu-north-1",
          "vpcs": {
            "vpc-1": {
              "id": "vpc-1",
              "instances": {
                "i-0a1b": {
                  "id": "i-0a1b",
                  "name": "build-01",
                  "user_data": "export DB_PASSWORD=Prod-Demo-6",
                  "user_data_secrets": {
                    "password": [
                      "Prod-Demo-6"
                    ]
                  }
                }
              },
              "name": "main",
              "security_groups": {
                "sg-1": {
                  "arn": "arn:aws:ec2:eu-north-1:123456789012:security-group/sg-1",
                  "id": "sg-1",
                  "name": "ssh",
                  "rules": {
                    "ingress": {
                      "protocols": {
                        "TCP": {
                          "ports": {
                            "22": {
                              "cidrs": [
                                {
                                  "CIDR": "0.0.0.0/0"
                                }
                              ]
                            }
                          }
                        }
                      }
                    }
                  }
                },
                "sg-2": {
                  "id": "sg-2",
                  "name": "build",
                  "rules": {}
                }
              }
            }
          }
        }
      }
    },
    "iam": {
      "findings": {
        "iam-password-policy-example-length": {
          "checked_items": 9,
          "compliance": null,
          "dashboard_name": "Rules",
          "description": "Minimum Password Length Too Short",
          "flagged_items": 1,
          "items": [
            "iam.password_policy.MinimumPasswordLength"
          ],
          "level": "danger",
          "path": "x",
          "rationale": "Some text.",
          "references": [],
          "remediation": null,
          "service": "EC2"
        },
        "iam-user-example-keys": {
          "checked_items": 9,
          "compliance": null,
          "dashboard_name": "Rules",
          "description": "User with Two Active Keys",
          "flagged_items": 1,
          "items": [
            "iam.users.anna.berg@nordlys.example.AccessKeys"
          ],
          "level": "warning",
          "path": "x",
          "rationale": "Some text.",
          "references": [],
          "remediation": null,
          "service": "EC2"
        }
      },
      "password_policy": {
        "MinimumPasswordLength": "8"
      },
      "users": {
        "anna.berg@nordlys.example": {
          "AccessKeys": [
            {
              "AccessKeyId": "AKIAIOSFODNN7EXAMPLE"
            }
          ],
          "arn": "arn:aws:iam::123456789012:user/anna.berg@nordlys.example",
          "id": "anna.berg@nordlys.example",
          "name": "anna.berg@nordlys.example"
        }
      }
    }
  }
}
