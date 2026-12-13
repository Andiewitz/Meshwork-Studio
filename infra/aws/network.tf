# The app's public address must survive stop/start. Without an Elastic IP the
# auto-assigned address changes on every start, which breaks the DuckDNS record
# that terminates TLS for the site. This address was allocated by hand first; the
# import block below adopts it so Terraform, not the console, owns it from now on.
resource "aws_eip" "app" {
  domain   = "vpc"
  instance = var.ec2_instance_id

  tags = { Name = "${local.name}-app" }
}

import {
  to = aws_eip.app
  id = "eipalloc-0e619a40d6431fd8f"
}
